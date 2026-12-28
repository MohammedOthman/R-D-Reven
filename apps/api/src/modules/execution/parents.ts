import { NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { prisma, type InitiativeStage, type Prisma, type ReviewStage } from '@revn/db';
import { withReason } from '../../common/reason';

const FINISHED_INITIATIVE: InitiativeStage[] = ['COMPLETED', 'CANCELLED'];

export function assertInitiativeOpen(stage: InitiativeStage): void {
  if (FINISHED_INITIATIVE.includes(stage)) {
    throw new UnprocessableEntityException(
      withReason(
        'execution.initiativeClosed',
        'This initiative is completed or cancelled, so it cannot be changed or added to.',
      ),
    );
  }
}

export function assertReviewOpen(stage: ReviewStage): void {
  if (stage === 'COMPLETED') {
    throw new UnprocessableEntityException(
      withReason(
        'execution.reviewClosed',
        'This review is completed, so it cannot be changed or added to.',
      ),
    );
  }
}

/**
 * Holds the initiative until the transaction ends and refuses a finished one.
 * Completing or cancelling updates the same row, so a child is either there
 * when the initiative is closed or refused because it already was.
 */
export async function lockOpenInitiative(
  tx: Prisma.TransactionClient,
  tenantId: string,
  initiativeId: string,
): Promise<void> {
  const [initiative] = await tx.$queryRaw<{ stage: InitiativeStage }[]>`
    SELECT "stage" FROM "initiatives"
    WHERE "id" = ${initiativeId} AND "tenantId" = ${tenantId} FOR UPDATE`;
  if (!initiative) throw initiativeNotFound();
  assertInitiativeOpen(initiative.stage);
}

/** The same for a review, whose completion counts its decisions and actions. */
export async function lockOpenReview(
  tx: Prisma.TransactionClient,
  tenantId: string,
  reviewId: string,
): Promise<void> {
  const [review] = await tx.$queryRaw<{ stage: ReviewStage }[]>`
    SELECT "stage" FROM "reviews"
    WHERE "id" = ${reviewId} AND "tenantId" = ${tenantId} FOR UPDATE`;
  if (!review) throw reviewNotFound();
  assertReviewOpen(review.stage);
}

/** A decision or outcome sits under one partnership; its initiative must too. */
export async function assertInitiativeInPartnership(
  tenantId: string,
  initiativeId: string | null | undefined,
  partnershipId: string,
): Promise<void> {
  if (!initiativeId) return;
  const initiative = await prisma.initiative.findFirst({
    where: { id: initiativeId, tenantId },
    select: { partnershipId: true },
  });
  if (!initiative) throw initiativeNotFound();
  if (initiative.partnershipId !== partnershipId) {
    throw new UnprocessableEntityException(
      withReason(
        'execution.initiativeOtherPartnership',
        'This initiative belongs to another partnership. Choose one from the same partnership.',
      ),
    );
  }
}

export const initiativeNotFound = () =>
  new NotFoundException(withReason('execution.initiativeNotFound', 'Initiative not found.'));
export const reviewNotFound = () =>
  new NotFoundException(withReason('execution.reviewNotFound', 'Review not found.'));
export const partnershipNotFound = () =>
  new NotFoundException(withReason('execution.partnershipNotFound', 'Partnership not found.'));

/** Saving nothing would still raise the version and fail someone else's save. */
export const nothingToChange = () =>
  new UnprocessableEntityException(
    withReason('execution.nothingToChange', 'There is nothing to change in this request.'),
  );
