import 'server-only';
import { forwardedGet } from '@/src/lib/api/server-fetch';
import type { AuthUser } from './types';

/**
 * Server-side session check — forwards the incoming request's cookies to the
 * API's `/auth/me` rather than verifying the JWT locally, so token
 * verification has exactly one implementation (the API's) instead of two
 * that could drift apart.
 */
export async function getCurrentUser(): Promise<AuthUser | null> {
  return (await forwardedGet<{ user: AuthUser }>('/auth/me'))?.user ?? null;
}
