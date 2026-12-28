import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, prisma, type Decision, type MembershipRole } from '@revn/db';
import { withEditor } from '../../../common/content-editors';
import { withReason } from '../../../common/reason';
import { assertActiveMembers } from '../../../common/tenant-checks';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import {
  assertInitiativeInPartnership,
  lockOpenReview,
  nothingToChange,
  reviewNotFound,
} from '../parents';

export interface CreateDecisionInput {
  type?: string;
  alternatives?: string;
  rationale: string;
  deciderId?: string;
  effectiveDate: string;
  impact?: string;
  initiativeId?: string;
  requiresApproval?: boolean;
}

export interface UpdateDecisionInput {
  version: number;
  status?: 'APPROVED' | 'REJECTED';
  approvalNote?: string;
  type?: string | null;
  alternatives?: string | null;
  rationale?: string;
  effectiveDate?: string;
  impact?: string | null;
}

// DEC-02 / §2.3: Executive's "Approve" cell is real capability here (unlike
// Partnership's own "Approve" cell, deferred because no approval workflow
// existed) — Owner is the tenant's ultimate authority throughout this app;
// Admin's cell is "Configure," a distinct capability this phase doesn't
// build a policy-configuration surface for, so Admin does not itself approve.
const APPROVE_ROLES: MembershipRole[] = ['OWNER', 'EXECUTIVE'];

@Injectable()
export class DecisionsService {
  private readonly logger = new Logger(DecisionsService.name);

  list(
    tenantId: string,
    filters: { partnershipId?: string; reviewId?: string },
  ): Promise<Decision[]> {
    return prisma.decision.findMany({
      where: { tenantId, ...filters },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  async get(tenantId: string, decisionId: string): Promise<Decision> {
    const decision = await prisma.decision.findFirst({ where: { id: decisionId, tenantId } });
    if (!decision) {
      throw new NotFoundException(withReason('execution.decisionNotFound', 'Decision not found.'));
    }
    return decision;
  }

  async createForReview(
    tenantId: string,
    reviewId: string,
    input: CreateDecisionInput,
    actingUserId: string,
  ): Promise<Decision> {
    const review = await prisma.review.findFirst({ where: { id: reviewId, tenantId } });
    if (!review) throw reviewNotFound();
    await assertInitiativeInPartnership(tenantId, input.initiativeId, review.partnershipId);
    await assertActiveMembers(tenantId, [input.deciderId]);

    const decision = await prisma.$transaction(async (tx) => {
      await lockOpenReview(tx, tenantId, reviewId);
      return tx.decision.create({
        data: {
          tenantId,
          partnershipId: review.partnershipId,
          reviewId,
          initiativeId: input.initiativeId,
          type: input.type,
          alternatives: input.alternatives,
          rationale: input.rationale,
          deciderId: input.deciderId ?? actingUserId,
          effectiveDate: new Date(input.effectiveDate),
          impact: input.impact,
          requiresApproval: input.requiresApproval ?? false,
          status: input.requiresApproval ? 'PENDING_APPROVAL' : 'RECORDED',
          contentEditorIds: [actingUserId],
          createdById: actingUserId,
          updatedById: actingUserId,
        },
      });
    });

    // PRD-required analytics event (§5.2's event schema) — fired once, at
    // the moment the decision is recorded.
    this.logger.log(
      `decision_recorded decision_id=${decision.id} type=${decision.type ?? '(untyped)'} relationship_id=${decision.partnershipId} approval_state=${decision.status}`,
    );
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'decision_recorded',
      objectType: 'Decision',
      objectId: decision.id,
      after: decision,
    });

    return decision;
  }

  async update(
    tenantId: string,
    decisionId: string,
    { version, status, approvalNote, ...data }: UpdateDecisionInput,
    actingUserId: string,
  ): Promise<Decision> {
    const current = await this.get(tenantId, decisionId);
    const membership = await prisma.membership.findFirst({
      where: { tenantId, userId: actingUserId, status: 'ACTIVE' },
    });

    // §2.3: Executive's own decisions capability is "Approve" only, not
    // "Yes" — the route itself accepts Executive (it must, to reach the
    // approval branch below), so plain field edits are blocked here instead.
    const editingContent = Object.values(data).some((value) => value !== undefined);
    if (membership?.role === 'EXECUTIVE' && !status) {
      throw new ForbiddenException(
        withReason(
          'execution.executiveCannotEditDecision',
          'Executives can approve or reject decisions, not edit them.',
        ),
      );
    }
    if (!editingContent && !status) throw nothingToChange();
    // INV-004 is worth nothing if the text can change after, or in the same
    // breath as, the approval that vouches for it.
    if (editingContent && (current.status === 'APPROVED' || current.status === 'REJECTED')) {
      throw new UnprocessableEntityException(
        withReason(
          'execution.decisionDecided',
          'This decision has already been approved or rejected. Record a new decision instead.',
        ),
      );
    }
    if (editingContent && status) {
      throw new UnprocessableEntityException(
        withReason(
          'execution.decisionEditAndDecide',
          'Approve or reject this decision as recorded, or edit it first. Do not do both in one step.',
        ),
      );
    }

    if (status) {
      if (current.status !== 'PENDING_APPROVAL') {
        throw new UnprocessableEntityException(
          withReason('execution.decisionNotPending', 'This decision is not pending approval.'),
        );
      }
      // INV-004: a decision cannot be approved by an unauthorized role or by
      // anyone who wrote it, whether they recorded it or changed it later.
      // Turning down your own is only withdrawing it, and without that a review
      // could wait for ever on a decision nobody else is able to settle.
      if (
        status === 'APPROVED' &&
        withEditor(current.contentEditorIds, current.createdById).includes(actingUserId)
      ) {
        throw new ForbiddenException(
          withReason(
            'execution.ownDecision',
            'You wrote or edited this decision, so someone else must approve it.',
          ),
        );
      }
      if (!membership || !APPROVE_ROLES.includes(membership.role)) {
        throw new ForbiddenException(
          withReason(
            'execution.decisionApprovalForbidden',
            'Only an owner or executive can approve or reject a restricted decision.',
          ),
        );
      }
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        // A completed review is closed with everything decided in it.
        if (current.reviewId) await lockOpenReview(tx, tenantId, current.reviewId);
        return tx.decision.update({
          where: { id: decisionId, tenantId, version },
          data: {
            ...data,
            contentEditorIds: editingContent
              ? withEditor(current.contentEditorIds, actingUserId)
              : undefined,
            effectiveDate: data.effectiveDate ? new Date(data.effectiveDate) : undefined,
            status,
            approvedById: status ? actingUserId : undefined,
            approvalNote: status ? approvalNote : undefined,
            decidedAt: status ? new Date() : undefined,
            updatedById: actingUserId,
            version: { increment: 1 },
          },
        });
      });
      await recordAuditEvent(tenantId, {
        actorId: actingUserId,
        action:
          status === 'APPROVED'
            ? 'decision_approved'
            : status === 'REJECTED'
              ? 'decision_rejected'
              : 'decision_updated',
        objectType: 'Decision',
        objectId: updated.id,
        before: current,
        after: updated,
      });
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException(
          withReason(
            'execution.decisionChanged',
            'This decision was changed by someone else. Refresh and try again.',
          ),
        );
      }
      throw error;
    }
  }
}
