import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { TenantWithRole } from './types';

/** Same forward-the-cookie pattern as `auth/session.ts`'s `getCurrentUser` — one implementation of "what does this session actually have access to," in the API. */
export async function getCurrentTenant(): Promise<TenantWithRole> {
  return (await forwardedGet<TenantWithRole>('/tenants/me')) ?? { tenant: null, role: null };
}
