import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, prisma, type MembershipRole, type Outcome, type OutcomeStatus } from '@revn/db';
import { withEditor } from '../../../common/content-editors';
import { withReason } from '../../../common/reason';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import {
  assertInitiativeInPartnership,
  nothingToChange,
  partnershipNotFound,
} from '../../execution/parents';
import { outcomeNotFound, peopleBehindOutcome } from '../outcome-proof';

export interface CreateOutcomeInput {
  partnershipId: string;
  initiativeId?: string;
  type: string;
  claimedResult: string;
  value?: string;
  unit?: string;
  period?: string;
}

/** On `value`, `unit` and `period` null removes the value and undefined leaves it alone. */
export interface UpdateOutcomeInput {
  version: number;
  status?: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'VERIFICATION_REQUIRED';
  verifierId?: string;
  verifierDisposition?: string;
  rejectionReason?: string;
  type?: string;
  claimedResult?: string;
  value?: string | null;
  unit?: string | null;
  period?: string | null;
}

// See schema.prisma's OutcomeStatus comment: Table 13's chain is read as a
// reachability list, not a strict sequence — a verifier takes one of three
// actions from Submitted, and Verification Required needs a documented
// recovery move back to Submitted once more evidence is attached, the same
// "stuck state" pattern as every prior state machine in this codebase.
const VALID_TRANSITIONS: Record<OutcomeStatus, OutcomeStatus[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['VERIFIED', 'REJECTED', 'VERIFICATION_REQUIRED'],
  VERIFICATION_REQUIRED: ['SUBMITTED'],
  VERIFIED: [],
  REJECTED: [],
  SUPERSEDED: [],
};

// §2.3's "Evidence/outcomes" row: Manager "Create"s (drafts and submits);
// Admin/Owner have full "Admin" control throughout.
const SUBMIT_ROLES: MembershipRole[] = ['OWNER', 'ADMIN', 'MANAGER'];
// Reviewer's cell is "Verify if assigned" — checked against Outcome.verifierId
// in the service, not by role alone; Admin/Owner's "Admin" cell verifies
// anything (no assignment restriction, same as everywhere else "Admin" beats
// a narrower role's gate).
const VERIFY_ROLES: MembershipRole[] = ['OWNER', 'ADMIN', 'REVIEWER'];
const PLAIN_FIELDS = ['type', 'claimedResult', 'value', 'unit', 'period'] as const;

// OUT-01's "type-specific validation applied" gate — no PRD-named type
// taxonomy exists to define richer per-type rules (same ADM-05-not-built
// gap as Decision.type), so this is the one generic rule that applies
// regardless of type: a claimed value needs its unit, and vice versa.
function assertValueHasUnit(value: unknown, unit: string | null | undefined): void {
  if ((value != null) !== !!unit) {
    throw new UnprocessableEntityException(
      withReason('evidence.valueNeedsUnit', 'A claimed value and its unit must be given together.'),
    );
  }
}

@Injectable()
export class OutcomesService {
  private readonly logger = new Logger(OutcomesService.name);

  list(
    tenantId: string,
    filters: { partnershipId?: string; initiativeId?: string },
  ): Promise<Outcome[]> {
    return prisma.outcome.findMany({
      where: { tenantId, ...filters },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  async get(tenantId: string, outcomeId: string): Promise<Outcome> {
    const newestFirst = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
    const outcome = await prisma.outcome.findFirst({
      where: { id: outcomeId, tenantId },
      include: {
        // With their own evidence: whoever supplied it may not verify either.
        contributions: {
          orderBy: newestFirst,
          include: { evidence: { orderBy: newestFirst } },
        },
        evidence: { orderBy: newestFirst },
      },
    });
    if (!outcome) throw outcomeNotFound();
    return outcome;
  }

  async create(
    tenantId: string,
    input: CreateOutcomeInput,
    actingUserId: string,
  ): Promise<Outcome> {
    const partnership = await prisma.partnership.findFirst({
      where: { id: input.partnershipId, tenantId },
      select: { id: true },
    });
    if (!partnership) throw partnershipNotFound();
    await assertInitiativeInPartnership(tenantId, input.initiativeId, input.partnershipId);
    assertValueHasUnit(input.value, input.unit);

    const outcome = await prisma.outcome.create({
      data: {
        tenantId,
        partnershipId: input.partnershipId,
        initiativeId: input.initiativeId,
        type: input.type,
        claimedResult: input.claimedResult,
        value: input.value,
        unit: input.unit,
        period: input.period,
        contentEditorIds: [actingUserId],
        createdById: actingUserId,
        updatedById: actingUserId,
      },
    });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'outcome_created',
      objectType: 'Outcome',
      objectId: outcome.id,
      after: outcome,
    });
    return outcome;
  }

  async update(
    tenantId: string,
    outcomeId: string,
    {
      version,
      status,
      verifierId,
      verifierDisposition,
      rejectionReason,
      ...fields
    }: UpdateOutcomeInput,
    actingUserId: string,
  ): Promise<Outcome> {
    const current = await prisma.outcome.findFirst({ where: { id: outcomeId, tenantId } });
    if (!current) throw outcomeNotFound();
    const membership = await prisma.membership.findFirst({
      where: { tenantId, userId: actingUserId, status: 'ACTIVE' },
    });

    const editingFields = PLAIN_FIELDS.some((key) => fields[key] !== undefined);
    if (editingFields || (!status && verifierId === undefined)) {
      if (!membership || !SUBMIT_ROLES.includes(membership.role)) {
        throw new ForbiddenException(
          withReason(
            'evidence.outcomeEditForbidden',
            'Only an owner, admin or manager can edit an outcome.',
          ),
        );
      }
      if (!editingFields) throw nothingToChange();
      if (current.status !== 'DRAFT') {
        throw new UnprocessableEntityException(
          withReason(
            'evidence.outcomeNotDraft',
            'An outcome can only be edited while it is a draft.',
          ),
        );
      }
      assertValueHasUnit(
        fields.value === undefined ? current.value : fields.value,
        fields.unit === undefined ? current.unit : fields.unit,
      );
    }

    let data: Prisma.OutcomeUncheckedUpdateInput = {
      ...fields,
      ...(editingFields
        ? { contentEditorIds: withEditor(current.contentEditorIds, actingUserId) }
        : {}),
      updatedById: actingUserId,
      version: { increment: 1 },
    };

    const reassigningVerifier = verifierId !== undefined && !status;
    if (reassigningVerifier) {
      if (!membership || !SUBMIT_ROLES.includes(membership.role)) {
        throw new ForbiddenException(
          withReason(
            'evidence.verifierChangeForbidden',
            'Only an owner, admin or manager can change the verifier.',
          ),
        );
      }
      if (current.status !== 'SUBMITTED') {
        throw new UnprocessableEntityException(
          withReason(
            'evidence.verifierNotChangeable',
            'Only a submitted outcome can be reassigned.',
          ),
        );
      }
      await this.validateVerifier(tenantId, verifierId, await peopleBehindOutcome(current));
      data.verifierId = verifierId;
    }
    if (verifierId !== undefined && status && status !== 'SUBMITTED') {
      throw new UnprocessableEntityException(
        withReason(
          'evidence.verifierChangeSeparate',
          'Change the verifier separately before verification.',
        ),
      );
    }

    if (status) {
      if (!VALID_TRANSITIONS[current.status].includes(status)) {
        throw new UnprocessableEntityException(
          withReason(
            'evidence.invalidTransition',
            `Cannot move an outcome from ${current.status} to ${status}.`,
            { from: current.status, to: status },
          ),
        );
      }

      if (status === 'SUBMITTED') {
        // OUT-02: submit to an authorized verifier.
        if (!membership || !SUBMIT_ROLES.includes(membership.role)) {
          throw new ForbiddenException(
            withReason(
              'evidence.submitForbidden',
              'Only an owner, admin or manager can submit an outcome.',
            ),
          );
        }
        const effectiveVerifierId = verifierId ?? current.verifierId;
        const involved = await peopleBehindOutcome(current);
        // The person submitting now replaces whoever submitted it before.
        await this.validateVerifier(tenantId, effectiveVerifierId, involved.add(actingUserId));
        data = {
          ...data,
          verifierId: effectiveVerifierId,
          submittedAt: new Date(),
          submittedById: actingUserId,
          // The last verifier's answer was about the previous submission. The
          // audit trail keeps it; the record must not show it against this one.
          verifiedAt: null,
          verifiedById: null,
          verifierDisposition: null,
          rejectionReason: null,
        };
        this.logger.log(
          `outcome_submitted outcome_id=${current.id} verifier_id=${effectiveVerifierId}`,
        );
      } else {
        // VERIFIED / REJECTED / VERIFICATION_REQUIRED — a verifier's decision.
        if (!membership || !VERIFY_ROLES.includes(membership.role)) {
          throw new ForbiddenException(
            withReason(
              'evidence.verifyForbidden',
              'Only an owner, admin or reviewer can verify an outcome.',
            ),
          );
        }
        // T-010 / INV-003's separation of duties. Proof added after this read
        // raises the version, so the write below fails instead of missing it.
        if ((await peopleBehindOutcome(current)).has(actingUserId)) {
          throw new ForbiddenException(
            withReason(
              'evidence.ownVerification',
              'You worked on this outcome or its evidence, so someone else must verify it.',
            ),
          );
        }
        // Reviewer's cell is "Verify if assigned" — Owner/Admin's "Admin"
        // cell has no such assignment restriction.
        if (membership.role === 'REVIEWER' && current.verifierId !== actingUserId) {
          throw new ForbiddenException(
            withReason(
              'evidence.notAssignedVerifier',
              'You are not the verifier assigned to this outcome.',
            ),
          );
        }

        if (status === 'VERIFIED') {
          // INV-003/T-009: cannot verify without at least one accessible evidence record.
          const evidenceCount = await prisma.evidence.count({ where: { tenantId, outcomeId } });
          if (evidenceCount === 0) {
            throw new UnprocessableEntityException(
              withReason(
                'evidence.verifyNeedsEvidence',
                'An outcome cannot be verified without at least one linked evidence record.',
              ),
            );
          }
        }
        if (status === 'REJECTED' && !rejectionReason?.trim()) {
          throw new UnprocessableEntityException(
            withReason('evidence.rejectionNeedsReason', 'Rejecting an outcome requires a reason.'),
          );
        }
        if (status === 'VERIFICATION_REQUIRED' && !verifierDisposition?.trim()) {
          throw new UnprocessableEntityException(
            withReason(
              'evidence.moreEvidenceNeedsReason',
              'Requesting more evidence requires a reason.',
            ),
          );
        }

        data = {
          ...data,
          ...(status === 'VERIFIED' ? { verifiedAt: new Date(), verifiedById: actingUserId } : {}),
          verifierDisposition,
          rejectionReason: status === 'REJECTED' ? rejectionReason : null,
        };
        if (status === 'VERIFIED') {
          this.logger.log(`outcome_verified outcome_id=${current.id} verifier_id=${actingUserId}`);
        }
      }
      data.status = status;
    }

    try {
      const updated = await prisma.outcome.update({
        where: { id: outcomeId, tenantId, version },
        data,
      });
      if (status) {
        await recordAuditEvent(tenantId, {
          actorId: actingUserId,
          action: `outcome_${status.toLowerCase()}`,
          objectType: 'Outcome',
          objectId: updated.id,
          before: current,
          after: updated,
        });
      } else if (editingFields || reassigningVerifier) {
        await recordAuditEvent(tenantId, {
          actorId: actingUserId,
          action: reassigningVerifier ? 'outcome_verifier_changed' : 'outcome_updated',
          objectType: 'Outcome',
          objectId: updated.id,
          before: current,
          after: updated,
        });
      }
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException(
          withReason(
            'evidence.outcomeChanged',
            'This outcome was changed by someone else. Refresh and try again.',
          ),
        );
      }
      throw error;
    }
  }

  /** Nobody is asked to verify what they would then be refused to verify. */
  private async validateVerifier(
    tenantId: string,
    verifierId: string | null | undefined,
    involved: Set<string>,
  ): Promise<void> {
    if (!verifierId) {
      throw new UnprocessableEntityException(
        withReason('evidence.verifierRequired', 'An assigned verifier is required.'),
      );
    }
    if (involved.has(verifierId)) {
      throw new UnprocessableEntityException(
        withReason(
          'evidence.verifierInvolved',
          'This person worked on the outcome or its evidence, so they cannot verify it. Choose another person.',
        ),
      );
    }
    const verifier = await prisma.membership.findFirst({
      where: { tenantId, userId: verifierId, status: 'ACTIVE', user: { status: 'ACTIVE' } },
    });
    if (!verifier || !VERIFY_ROLES.includes(verifier.role)) {
      throw new UnprocessableEntityException(
        withReason(
          'evidence.verifierNotEligible',
          'The verifier must be an active owner, admin or reviewer in this organization.',
        ),
      );
    }
  }
}
