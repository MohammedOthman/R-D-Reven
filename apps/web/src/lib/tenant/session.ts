import 'server-only';
import { getLocale } from 'next-intl/server';
import { redirect } from '@/src/i18n/navigation';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { TenantWithRole } from './types';

/**
 * Same forward-the-cookie pattern as `auth/session.ts`'s `getCurrentUser` — one implementation of "what does this session actually have access to," in the API.
 *
 * Goes to sign-in when the session has ended. The layout checks that too, but
 * layouts are not rendered again on navigation inside the app, so a tab left
 * open would tell its owner they have no access.
 */
export async function getCurrentTenant(): Promise<TenantWithRole> {
  const signIn = async () => redirect({ href: '/sign-in', locale: await getLocale() });
  return (
    (await forwardedGet<TenantWithRole>('/tenants/me', signIn)) ?? { tenant: null, role: null }
  );
}
