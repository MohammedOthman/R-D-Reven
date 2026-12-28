import { NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { prisma, type Outcome, type OutcomeStatus, type Prisma } from '@revn/db';
import { withEditor } from '../../common/content-editors';
import { withReason } from '../../common/reason';

const PROOF_OPEN: OutcomeStatus[] = ['DRAFT', 'VERIFICATION_REQUIRED'];

export const outcomeNotFound = () =>
  new NotFoundException(withReason('evidence.outcomeNotFound', 'Outcome not found.'));

/**
 * Call first in any transaction that changes evidence or contributions. It
 * locks the outcomes they support, refuses once one is with a verifier or
 * decided, and bumps each version so that a verifier holding an older page
 * gets a conflict instead of vouching for proof they have not seen.
 *
 * The person is remembered on the outcome too: evidence and contributions keep
 * only their creator and last editor, and nobody in between may verify either.
 */
export async function touchOutcomesForProof(
  tx: Prisma.TransactionClient,
  tenantId: string,
  outcomeIds: (string | null | undefined)[],
  actingUserId: string,
): Promise<void> {
  // One order for everyone, so two writers never wait on each other.
  const ids = [...new Set(outcomeIds.filter((id): id is string => !!id))].sort();
  for (const id of ids) {
    const [outcome] = await tx.$queryRaw<{ status: OutcomeStatus; contentEditorIds: string[] }[]>`
      SELECT "status", "contentEditorIds" FROM "outcomes"
      WHERE "id" = ${id} AND "tenantId" = ${tenantId} FOR UPDATE`;
    if (!outcome) throw outcomeNotFound();
    if (!PROOF_OPEN.includes(outcome.status)) {
      throw new UnprocessableEntityException(
        withReason(
          'evidence.outcomeLocked',
          'Evidence and contributions can change only while the outcome is a draft or needs more evidence.',
        ),
      );
    }
    await tx.outcome.update({
      where: { id },
      data: {
        contentEditorIds: withEditor(outcome.contentEditorIds, actingUserId),
        updatedById: actingUserId,
        version: { increment: 1 },
      },
    });
  }
}

/**
 * INV-003 / T-010: everyone with a hand in the outcome or its proof, none of
 * whom may verify it. Replaced evidence counts: it shaped the claim.
 */
export async function peopleBehindOutcome(
  outcome: Pick<Outcome, 'id' | 'tenantId' | 'createdById' | 'submittedById' | 'contentEditorIds'>,
): Promise<Set<string>> {
  const { id: outcomeId, tenantId } = outcome;
  const [evidence, contributions] = await Promise.all([
    prisma.evidence.findMany({
      where: { tenantId, OR: [{ outcomeId }, { contribution: { outcomeId } }] },
      select: { createdById: true, updatedById: true },
    }),
    prisma.contribution.findMany({
      where: { tenantId, OR: [{ outcomeId }, { evidence: { some: { outcomeId } } }] },
      select: { actorId: true, createdById: true, updatedById: true },
    }),
  ]);
  const people = [
    outcome.createdById,
    outcome.submittedById,
    ...outcome.contentEditorIds,
    ...[...evidence, ...contributions].flatMap((row) => Object.values(row)),
  ];
  return new Set(people.filter((id): id is string => !!id));
}
