import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { Member, Invitation, MemberSummary } from './types';

/** Only called by the Administration page after it's already confirmed OWNER/ADMIN from `getCurrentTenant()` — a 403 here would mean that check and this one disagree, which shouldn't happen. */
export async function getMembers(tenantId: string): Promise<Member[]> {
  const result = await forwardedGet<{ members: Member[] }>(`/tenants/${tenantId}/members`);
  return result?.members ?? [];
}

export async function getInvitations(tenantId: string): Promise<Invitation[]> {
  const result = await forwardedGet<{ invitations: Invitation[] }>(
    `/tenants/${tenantId}/invitations`,
  );
  return result?.invitations ?? [];
}

/** Any tenant member with portfolio-read access can call this — used to populate the owner/sponsor picker on a partnership, not for member management. */
export async function getMemberDirectory(tenantId: string): Promise<MemberSummary[]> {
  const result = await forwardedGet<{ members: MemberSummary[] }>(
    `/tenants/${tenantId}/members/directory`,
  );
  return result?.members ?? [];
}
