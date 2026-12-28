import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  Prisma,
  prisma,
  type Agreement,
  type AgreementStatus,
  type AgreementVersion,
} from '@revn/db';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import { inWords } from '../../../common/plain-words';
import { withReason } from '../../../common/reason';
import { assertValidRange, closeOpenEnded } from '../date-range';
import {
  assertIndependentApprover,
  assertMayChangeVersion,
  versionChanged,
  withEditor,
} from '../version-approval';

export interface CreateAgreementInput {
  partnershipId: string;
  sourceRef?: string;
}

export interface UpdateAgreementInput {
  version: number;
  status?: 'IN_REVIEW' | 'CAPTURED' | 'SUSPENDED' | 'EFFECTIVE' | 'EXPIRED' | 'TERMINATED';
  transitionReason?: string | null;
  sourceRef?: string | null;
}

export interface CreateAgreementVersionInput {
  initiativeId?: string;
  terms?: string;
  effectiveFrom: string;
  effectiveTo?: string;
}

export interface UpdateAgreementVersionInput {
  version: number;
  approvalStatus?: 'APPROVED';
  terms?: string | null;
  effectiveFrom?: string;
  effectiveTo?: string | null;
}

/**
 * Table 13's Agreement row draws one arrow-chain (Captured → In Review →
 * Effective → Amended → Suspended → Expired → Terminated) with no reverse
 * moves, the same literal-vs-recovery gap every prior state machine in this
 * codebase has had — Suspended⇄Effective is the one added recovery move
 * (documented deviation, matching Partnership/Initiative/Action/Outcome).
 * Effective and Amended are deliberately NOT manually settable here —
 * they're the side effect of approving an AgreementVersion (see
 * `updateVersion` below), never a direct PATCH.
 */
const VALID_TRANSITIONS: Record<AgreementStatus, AgreementStatus[]> = {
  CAPTURED: ['IN_REVIEW', 'TERMINATED'],
  IN_REVIEW: ['CAPTURED', 'TERMINATED'],
  EFFECTIVE: ['SUSPENDED', 'EXPIRED', 'TERMINATED'],
  AMENDED: ['SUSPENDED', 'EXPIRED', 'TERMINATED'],
  SUSPENDED: ['EFFECTIVE', 'TERMINATED'],
  EXPIRED: [],
  TERMINATED: [],
};

// A version can only be approved while the parent is actually open for it —
// not before review has started, not after the agreement has exited.
const APPROVABLE_AGREEMENT_STATUSES: AgreementStatus[] = ['IN_REVIEW', 'EFFECTIVE', 'AMENDED'];

/** A Reviewer approves versions but cannot open initiatives, so the version says what it is linked to. */
const WITH_INITIATIVE = {
  initiative: { select: { id: true, objective: true } },
} satisfies Prisma.AgreementVersionInclude;

type AgreementVersionWithInitiative = Prisma.AgreementVersionGetPayload<{
  include: typeof WITH_INITIATIVE;
}>;

const agreementNotFound = () =>
  new NotFoundException(withReason('commercial.agreementNotFound', 'Agreement not found.'));

function nextStatusAfterApproval(current: AgreementStatus): AgreementStatus {
  return current === 'IN_REVIEW' ? 'EFFECTIVE' : 'AMENDED';
}

@Injectable()
export class AgreementsService {
  private readonly logger = new Logger(AgreementsService.name);

  list(tenantId: string, partnershipId?: string): Promise<Agreement[]> {
    return prisma.agreement.findMany({
      where: { tenantId, ...(partnershipId ? { partnershipId } : {}) },
      orderBy: { createdAt: 'desc' },
    });
  }

  async get(tenantId: string, agreementId: string) {
    const agreement = await prisma.agreement.findFirst({
      where: { id: agreementId, tenantId },
      include: { versions: { orderBy: { versionNumber: 'desc' }, include: WITH_INITIATIVE } },
    });
    if (!agreement) {
      throw agreementNotFound();
    }
    return agreement;
  }

  private async getPlain(tenantId: string, agreementId: string): Promise<Agreement> {
    const agreement = await prisma.agreement.findFirst({ where: { id: agreementId, tenantId } });
    if (!agreement) {
      throw agreementNotFound();
    }
    return agreement;
  }

  async create(
    tenantId: string,
    input: CreateAgreementInput,
    actingUserId: string,
  ): Promise<Agreement> {
    const partnership = await prisma.partnership.findFirst({
      where: { id: input.partnershipId, tenantId },
      select: { id: true },
    });
    if (!partnership) {
      throw new NotFoundException(
        withReason('commercial.partnershipNotFound', 'Partnership not found.'),
      );
    }

    const agreement = await prisma.agreement.create({
      data: {
        tenantId,
        partnershipId: input.partnershipId,
        sourceRef: input.sourceRef,
        createdById: actingUserId,
        updatedById: actingUserId,
      },
    });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'agreement_created',
      objectType: 'Agreement',
      objectId: agreement.id,
      after: agreement,
    });
    return agreement;
  }

  async update(
    tenantId: string,
    agreementId: string,
    { version, status, transitionReason, sourceRef }: UpdateAgreementInput,
    actingUserId: string,
  ): Promise<Agreement> {
    const current = await this.getPlain(tenantId, agreementId);

    const statusChanges = status !== undefined && status !== current.status;
    const reason = statusChanges ? transitionReason?.trim() : undefined;
    if (statusChanges) {
      if (!VALID_TRANSITIONS[current.status].includes(status)) {
        throw new UnprocessableEntityException(
          withReason(
            'commercial.statusNotAllowed',
            `An agreement can't move from "${inWords(current.status)}" to "${inWords(status)}".`,
            { from: current.status, to: status },
          ),
        );
      }
    }

    try {
      const updated = await prisma.agreement.update({
        where: { id: agreementId, tenantId, version },
        data: {
          sourceRef,
          status,
          updatedById: actingUserId,
          version: { increment: 1 },
        },
      });
      if (statusChanges) {
        this.logger.log(
          `agreement_status_changed agreement_id=${updated.id} from=${current.status} to=${updated.status} reason=${reason || '(none)'}`,
        );
      }
      await recordAuditEvent(tenantId, {
        actorId: actingUserId,
        action: statusChanges ? 'agreement_status_changed' : 'agreement_updated',
        objectType: 'Agreement',
        objectId: updated.id,
        before: current,
        // The agreement has no column for it: the trail is where it is kept.
        after: reason ? { ...updated, transitionReason: reason } : updated,
      });
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException(
          withReason(
            'commercial.agreementChanged',
            'This agreement was changed by someone else. Refresh and try again.',
          ),
        );
      }
      throw error;
    }
  }

  async createVersion(
    tenantId: string,
    agreementId: string,
    input: CreateAgreementVersionInput,
    actingUserId: string,
  ): Promise<AgreementVersionWithInitiative> {
    const effectiveFrom = new Date(input.effectiveFrom);
    const effectiveTo = input.effectiveTo ? new Date(input.effectiveTo) : undefined;
    assertValidRange(effectiveFrom, effectiveTo);

    const created = await prisma.$transaction(async (tx) => {
      // One drafter at a time, so each reads the number the last one took.
      await tx.$queryRaw`SELECT 1 FROM "agreements" WHERE "id" = ${agreementId} AND "tenantId" = ${tenantId} FOR UPDATE`;
      const agreement = await tx.agreement.findFirst({ where: { id: agreementId, tenantId } });
      if (!agreement) {
        throw agreementNotFound();
      }
      if (agreement.status === 'EXPIRED' || agreement.status === 'TERMINATED') {
        throw new UnprocessableEntityException(
          withReason(
            'commercial.agreementClosed',
            `You can't add a version to an agreement that is "${inWords(agreement.status)}".`,
            { status: agreement.status },
          ),
        );
      }
      if (input.initiativeId) {
        const initiative = await tx.initiative.findFirst({
          where: { id: input.initiativeId, tenantId },
          select: { partnershipId: true },
        });
        if (!initiative) {
          throw new NotFoundException(
            withReason('commercial.initiativeNotFound', 'Initiative not found.'),
          );
        }
        if (initiative.partnershipId !== agreement.partnershipId) {
          throw new UnprocessableEntityException(
            withReason(
              'commercial.initiativeElsewhere',
              'Choose an initiative from the same partnership as this agreement.',
            ),
          );
        }
      }

      const last = await tx.agreementVersion.findFirst({
        where: { agreementId, tenantId },
        orderBy: { versionNumber: 'desc' },
        select: { versionNumber: true },
      });
      return tx.agreementVersion.create({
        data: {
          tenantId,
          agreementId,
          initiativeId: input.initiativeId,
          terms: input.terms,
          effectiveFrom,
          effectiveTo,
          versionNumber: (last?.versionNumber ?? 0) + 1,
          contentEditorIds: [actingUserId],
          createdById: actingUserId,
          updatedById: actingUserId,
        },
        include: WITH_INITIATIVE,
      });
    });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'agreement_version_created',
      objectType: 'AgreementVersion',
      objectId: created.id,
      after: created,
    });
    return created;
  }

  async updateVersion(
    tenantId: string,
    agreementId: string,
    versionId: string,
    { version, approvalStatus, terms, effectiveFrom, effectiveTo }: UpdateAgreementVersionInput,
    actingUserId: string,
  ): Promise<AgreementVersionWithInitiative> {
    const current = await prisma.agreementVersion.findFirst({
      where: { id: versionId, agreementId, tenantId },
      include: WITH_INITIATIVE,
    });
    if (!current) {
      throw new NotFoundException(withReason('commercial.versionNotFound', 'Version not found.'));
    }
    const isApproving = approvalStatus === 'APPROVED';
    const editingContent =
      terms !== undefined || effectiveFrom !== undefined || effectiveTo !== undefined;
    await assertMayChangeVersion(tenantId, actingUserId, current, {
      approving: isApproving,
      editing: editingContent,
    });
    // The write below requires this same version, so from here on `current` is
    // exactly the row being changed, its list of editors included.
    if (current.version !== version) throw versionChanged();

    const candidateFrom = effectiveFrom ? new Date(effectiveFrom) : current.effectiveFrom;
    const candidateTo =
      effectiveTo !== undefined
        ? effectiveTo
          ? new Date(effectiveTo)
          : null
        : current.effectiveTo;
    assertValidRange(candidateFrom, candidateTo);

    const effectiveData: Prisma.AgreementVersionUncheckedUpdateInput = {
      terms,
      effectiveFrom: effectiveFrom ? candidateFrom : undefined,
      effectiveTo: effectiveTo !== undefined ? candidateTo : undefined,
      contentEditorIds: editingContent ? withEditor(current, actingUserId) : undefined,
      updatedById: actingUserId,
      version: { increment: 1 },
    };

    if (isApproving) {
      const agreement = await this.getPlain(tenantId, agreementId);
      if (!APPROVABLE_AGREEMENT_STATUSES.includes(agreement.status)) {
        throw new UnprocessableEntityException(
          withReason(
            'commercial.agreementNotApprovable',
            `You can't approve a version while the agreement is "${inWords(agreement.status)}".`,
            { status: agreement.status },
          ),
        );
      }
      const exception = await assertIndependentApprover(tenantId, actingUserId, current);

      effectiveData.approvalStatus = 'APPROVED';
      effectiveData.approvedById = actingUserId;
      effectiveData.approvedAt = new Date();

      try {
        const { updated, closed } = await prisma.$transaction(async (tx) => {
          // Claiming the agreement at the version just read serializes
          // approvals with each other and with status changes. Only then is
          // the overlap check below reading a settled set of siblings.
          await tx.agreement.update({
            where: { id: agreementId, tenantId, version: agreement.version },
            data: {
              status: nextStatusAfterApproval(agreement.status),
              updatedById: actingUserId,
              version: { increment: 1 },
            },
          });
          const siblings = await tx.agreementVersion.findMany({
            where: { agreementId, tenantId, approvalStatus: 'APPROVED', id: { not: versionId } },
          });
          const closed: { before: AgreementVersion; after: AgreementVersion }[] = [];
          for (const { version: before, effectiveTo: lastDay } of closeOpenEnded(
            candidateFrom,
            candidateTo,
            siblings,
          )) {
            const after = await tx.agreementVersion.update({
              where: { id: before.id, tenantId },
              data: {
                effectiveTo: lastDay,
                updatedById: actingUserId,
                version: { increment: 1 },
              },
            });
            closed.push({ before, after });
          }
          const updated = await tx.agreementVersion.update({
            where: { id: versionId, tenantId, version },
            data: effectiveData,
            include: WITH_INITIATIVE,
          });
          return { updated, closed };
        });
        for (const { before, after } of closed) {
          await recordAuditEvent(tenantId, {
            actorId: actingUserId,
            action: 'agreement_version_closed',
            objectType: 'AgreementVersion',
            objectId: after.id,
            before,
            after,
          });
        }
        await recordAuditEvent(tenantId, {
          actorId: actingUserId,
          action: 'agreement_version_approved',
          objectType: 'AgreementVersion',
          objectId: updated.id,
          before: current,
          after: { ...updated, ...exception },
        });
        return updated;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
          throw versionChanged();
        }
        throw error;
      }
    }

    try {
      const updated = await prisma.agreementVersion.update({
        where: { id: versionId, tenantId, version },
        data: effectiveData,
        include: WITH_INITIATIVE,
      });
      await recordAuditEvent(tenantId, {
        actorId: actingUserId,
        action: 'agreement_version_updated',
        objectType: 'AgreementVersion',
        objectId: updated.id,
        before: current,
        after: updated,
      });
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw versionChanged();
      }
      throw error;
    }
  }
}
