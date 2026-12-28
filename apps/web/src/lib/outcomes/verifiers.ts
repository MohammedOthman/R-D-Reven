import { activeMembers, type MemberSummary } from '../members/types';
import type { Outcome } from './types';

const VERIFIER_ROLES = ['OWNER', 'ADMIN', 'REVIEWER'];

/**
 * Everyone who wrote or submitted an outcome, supplied its proof, or is
 * credited with a contribution to it. None of them may verify it. Mirrors
 * `peopleBehindOutcome` in the API, which has the last word.
 */
export function outcomeContributors(outcome: Outcome): Set<string> {
  const contributions = outcome.contributions ?? [];
  const evidence = [
    ...(outcome.evidence ?? []),
    ...contributions.flatMap((contribution) => contribution.evidence ?? []),
  ];
  return new Set(
    [
      outcome.createdById,
      ...outcome.contentEditorIds,
      outcome.submittedById,
      ...contributions.map((contribution) => contribution.actorId),
      ...[...contributions, ...evidence].flatMap((item) => [item.createdById, item.updatedById]),
    ].filter((id): id is string => !!id),
  );
}

/** The people who can verify an outcome. Pass who is submitting it: that rules them out too. */
export function outcomeVerifiers(
  members: MemberSummary[],
  outcome: Outcome,
  submitterId?: string,
): MemberSummary[] {
  const involved = outcomeContributors(outcome);
  return activeMembers(members).filter(
    (member) =>
      VERIFIER_ROLES.includes(member.role) && !involved.has(member.id) && member.id !== submitterId,
  );
}
