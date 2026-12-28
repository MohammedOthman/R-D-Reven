import {
  ConflictException,
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma, prisma, type Review, type ReviewStage } from '@revn/db';
import { startOfToday } from '../../../common/calendar-day';
import { withReason } from '../../../common/reason';
import { assertActiveMembers } from '../../../common/tenant-checks';
import { recordAuditEvent } from '../../audit-operations/audit.service';
import { assertReviewOpen, partnershipNotFound, reviewNotFound } from '../parents';

export interface CreateReviewInput {
  partnershipId: string;
  scheduledFor: string;
  period?: string;
  ownerId?: string;
  participantUserIds?: string[];
}

/** On `period`, `ownerId` and `notes` null removes the value and undefined leaves it alone. */
export interface UpdateReviewInput {
  version: number;
  stage?: ReviewStage;
  scheduledFor?: string;
  period?: string | null;
  ownerId?: string | null;
  participantUserIds?: string[];
  notes?: string | null;
  notesClassification?: string;
  nextReviewAt?: string;
}

/**
 * Unlike Partnership/Initiative/Action, nothing in the PRD suggests a
 * "stuck" state a review needs to recover from — the path stays exactly as
 * literal as Table 13 draws it. `Reopened` is a real state kept for the
 * enum but unreachable here — REV-06 ("reopen as revision") is P1, deferred.
 */
const VALID_TRANSITIONS: Record<ReviewStage, ReviewStage[]> = {
  SCHEDULED: ['IN_PREPARATION'],
  IN_PREPARATION: ['IN_PROGRESS'],
  IN_PROGRESS: ['COMPLETED'],
  COMPLETED: [],
  REOPENED: [],
};

@Injectable()
export class ReviewsService {
  private readonly logger = new Logger(ReviewsService.name);

  list(tenantId: string, partnershipId?: string): Promise<Review[]> {
    return prisma.review.findMany({
      where: { tenantId, ...(partnershipId ? { partnershipId } : {}) },
      orderBy: [{ scheduledFor: 'desc' }, { id: 'desc' }],
    });
  }

  async get(tenantId: string, reviewId: string) {
    const review = await prisma.review.findFirst({
      where: { id: reviewId, tenantId },
      include: {
        decisions: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        actions: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!review) throw reviewNotFound();
    return review;
  }

  private async getPlain(tenantId: string, reviewId: string): Promise<Review> {
    const review = await prisma.review.findFirst({ where: { id: reviewId, tenantId } });
    if (!review) throw reviewNotFound();
    return review;
  }

  async create(tenantId: string, input: CreateReviewInput, actingUserId: string): Promise<Review> {
    const partnership = await prisma.partnership.findFirst({
      where: { id: input.partnershipId, tenantId },
    });
    if (!partnership) throw partnershipNotFound();
    await assertActiveMembers(tenantId, [input.ownerId, ...(input.participantUserIds ?? [])]);

    const review = await prisma.review.create({
      data: {
        tenantId,
        partnershipId: input.partnershipId,
        scheduledFor: new Date(input.scheduledFor),
        period: input.period,
        ownerId: input.ownerId,
        participantUserIds: input.participantUserIds ?? [],
        createdById: actingUserId,
        updatedById: actingUserId,
      },
    });
    await recordAuditEvent(tenantId, {
      actorId: actingUserId,
      action: 'review_created',
      objectType: 'Review',
      objectId: review.id,
      after: review,
    });
    return review;
  }

  async update(
    tenantId: string,
    reviewId: string,
    { version, stage, nextReviewAt, ...data }: UpdateReviewInput,
    actingUserId: string,
  ): Promise<Review> {
    const current = await this.getPlain(tenantId, reviewId);
    assertReviewOpen(current.stage);
    await assertActiveMembers(tenantId, [
      data.ownerId === current.ownerId ? undefined : data.ownerId,
      ...(data.participantUserIds ?? []).filter((id) => !current.participantUserIds.includes(id)),
    ]);

    const targetStage = stage ?? current.stage;
    const completing = targetStage === 'COMPLETED';
    if (stage && stage !== current.stage) {
      if (!VALID_TRANSITIONS[current.stage].includes(stage)) {
        throw new UnprocessableEntityException(
          withReason(
            'execution.invalidReviewTransition',
            `Cannot move a review from ${current.stage} to ${stage}.`,
            { from: current.stage, to: stage },
          ),
        );
      }
    }

    let snapshotFields:
      { snapshotId: string; snapshot: Prisma.InputJsonValue; snapshotAt: Date } | undefined;
    if (stage === 'IN_PREPARATION' && current.stage !== 'IN_PREPARATION') {
      snapshotFields = await this.captureSnapshot(tenantId, current.partnershipId);
    }

    if (completing) await this.assertNextReviewAhead(tenantId, nextReviewAt);

    try {
      const review = await prisma.$transaction(async (tx) => {
        const updated = await tx.review.update({
          where: { id: reviewId, tenantId, version },
          data: {
            ...data,
            scheduledFor: data.scheduledFor ? new Date(data.scheduledFor) : undefined,
            notesClassification: data.notesClassification as
              Review['notesClassification'] | undefined,
            stage: targetStage,
            ...(snapshotFields ?? {}),
            nextReviewAt: nextReviewAt ? new Date(nextReviewAt) : undefined,
            completedAt: completing ? new Date() : undefined,
            updatedById: actingUserId,
            version: { increment: 1 },
          },
        });

        // Counted after the update above has locked the review. New decisions
        // and actions take the same lock, so none can slip in before the commit.
        if (completing) {
          const pendingDecisions = await tx.decision.count({
            where: { reviewId, tenantId, status: 'PENDING_APPROVAL' },
          });
          const openActions = await tx.action.count({
            where: { reviewId, tenantId, status: { in: ['OPEN', 'IN_PROGRESS', 'BLOCKED'] } },
          });
          if (pendingDecisions > 0 || openActions > 0) {
            throw new UnprocessableEntityException(
              withReason(
                'execution.reviewHasOpenItems',
                `This review still has open items. Decisions waiting for approval: ${pendingDecisions}. Follow-up actions still open: ${openActions}.`,
                { pendingDecisions, openActions },
              ),
            );
          }
        }

        // Only completing a review sets the partnership's next date.
        if (completing && nextReviewAt) {
          await tx.partnership.update({
            where: { id: current.partnershipId },
            data: { nextReviewAt: new Date(nextReviewAt), version: { increment: 1 } },
          });
        }

        return updated;
      });

      if (completing) {
        const [decisions, followups] = await Promise.all([
          prisma.decision.count({ where: { reviewId, tenantId } }),
          prisma.action.count({ where: { reviewId, tenantId } }),
        ]);
        // PRD-required analytics event (§5.2's event schema).
        this.logger.log(
          `review_completed review_id=${review.id} relationship_id=${review.partnershipId} snapshot_id=${review.snapshotId ?? '(none)'} decisions=${decisions} followups=${followups}`,
        );
      }
      if (stage && stage !== current.stage) {
        await recordAuditEvent(tenantId, {
          actorId: actingUserId,
          action: 'review_stage_changed',
          objectType: 'Review',
          objectId: review.id,
          before: current,
          after: review,
        });
      }

      return review;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException(
          withReason(
            'execution.reviewChanged',
            'This review was changed by someone else. Refresh and try again.',
          ),
        );
      }
      throw error;
    }
  }

  private async assertNextReviewAhead(
    tenantId: string,
    nextReviewAt: string | undefined,
  ): Promise<void> {
    if (!nextReviewAt) {
      throw new UnprocessableEntityException(
        withReason(
          'execution.nextReviewRequired',
          'Completing a review requires the next review date.',
        ),
      );
    }
    const { timezone } = await prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const tomorrow = startOfToday(new Date(), timezone).getTime() + 24 * 60 * 60 * 1000;
    if (new Date(nextReviewAt).getTime() < tomorrow) {
      throw new UnprocessableEntityException(
        withReason('execution.nextReviewNotAhead', 'The next review date must be after today.'),
      );
    }
  }

  /** REV-02: "prepare review snapshot of health, progress, changes, exceptions and decisions due." */
  private async captureSnapshot(
    tenantId: string,
    partnershipId: string,
  ): Promise<{ snapshotId: string; snapshot: Prisma.InputJsonValue; snapshotAt: Date }> {
    const [partnership, initiatives] = await Promise.all([
      prisma.partnership.findFirst({
        where: { id: partnershipId, tenantId },
        select: { stage: true, health: true, nextReviewAt: true },
      }),
      prisma.initiative.findMany({
        where: { partnershipId, tenantId },
        select: { id: true, objective: true, stage: true, health: true },
      }),
    ]);

    return {
      snapshotId: randomUUID(),
      snapshot: {
        partnership: partnership ?? null,
        initiatives,
      } as Prisma.InputJsonValue,
      snapshotAt: new Date(),
    };
  }
}
