import type { MembershipRole } from '../tenant/types';

export type MembershipStatus = 'ACTIVE' | 'SUSPENDED' | 'REMOVED';

export interface Member {
  id: string;
  role: MembershipRole;
  status: MembershipStatus;
  createdAt: string;
  user: { id: string; name: string; email: string };
}

export interface Invitation {
  id: string;
  email: string;
  role: MembershipRole;
  expiresAt: string;
  createdAt: string;
}

export interface InvitationResult {
  invited: true;
  /** Only when this installation sends no email: whoever invites shares the link. */
  acceptUrl?: string;
  /** The person was removed earlier and is a member again at once, without an invitation. */
  restored?: true;
}

/**
 * Everyone who is or was in the organization. Records keep naming people after
 * they leave, so this includes them; offer only `activeMembers` in a picker.
 */
export interface MemberSummary {
  id: string;
  name: string;
  email: string;
  role: MembershipRole;
  status: MembershipStatus;
}

export const activeMembers = (members: MemberSummary[]) =>
  members.filter((member) => member.status === 'ACTIVE');

/**
 * What a picker offers: active members, plus whoever the record already names
 * even if they have left. Without them the field would look empty, and saving
 * something else would seem to change it.
 */
export const pickableMembers = (
  members: MemberSummary[],
  ...saved: (string | null | undefined)[]
) => members.filter((member) => member.status === 'ACTIVE' || saved.includes(member.id));
