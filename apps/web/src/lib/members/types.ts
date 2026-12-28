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
