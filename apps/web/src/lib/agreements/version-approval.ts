import type { MemberSummary } from '../members/types';
import type { MembershipRole } from '../tenant/types';

/** Who may approve an agreement or commercial rule version. */
export const VERSION_APPROVE_ROLES: MembershipRole[] = ['OWNER', 'ADMIN', 'REVIEWER'];

/** What agreement and commercial rule versions have in common. */
export interface ApprovableVersion {
  id: string;
  versionNumber: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  approvalStatus: 'DRAFT' | 'APPROVED';
  contentEditorIds: string[];
}

/**
 * Nobody approves what they wrote, unless the organization has no one else who
 * could. Mirrors the API, which has the last word.
 */
export function mayApprove(
  version: ApprovableVersion,
  members: MemberSummary[],
  userId: string,
): boolean {
  if (!version.contentEditorIds.includes(userId)) return true;
  return !members.some(
    (member) =>
      member.id !== userId &&
      member.status === 'ACTIVE' &&
      VERSION_APPROVE_ROLES.includes(member.role),
  );
}

/**
 * The earlier approved version without an end date that approving `candidate`
 * will close, and the last day it will be in force. The API closes it in the
 * same step, so the person has to be told before they agree.
 */
export function versionToClose(
  candidate: ApprovableVersion,
  versions: ApprovableVersion[],
): { versionNumber: number; lastDay: string } | null {
  const earlier = versions.find(
    (version) =>
      version.id !== candidate.id &&
      version.approvalStatus === 'APPROVED' &&
      version.effectiveTo === null &&
      new Date(version.effectiveFrom) < new Date(candidate.effectiveFrom),
  );
  if (!earlier) return null;
  const lastDay = new Date(candidate.effectiveFrom);
  lastDay.setUTCDate(lastDay.getUTCDate() - 1);
  return { versionNumber: earlier.versionNumber, lastDay: lastDay.toISOString() };
}

/** Both are `yyyy-mm-dd` from a date input, or empty. */
export const endsBeforeStart = (from: string, to: string) => !!from && !!to && to < from;
