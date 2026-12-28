import 'server-only';
import { cookies } from 'next/headers';
import { SERVER_API_URL } from './server-url';

/**
 * Server-side GET with the visitor's own cookies. `null` means the API
 * answered that there is nothing here for this session: not signed in, not
 * allowed, or not found. Any other failure throws, so the error screen shows.
 * Returning "nothing" for those would tell someone their portfolio is empty,
 * or send them to create a second organization, because the API was down.
 *
 * `whenSignedOut` replaces `null` for a session that has ended, where the
 * caller would otherwise read it as "not allowed".
 */
export async function forwardedGet<T>(
  path: string,
  whenSignedOut?: () => Promise<never>,
): Promise<T | null> {
  const cookieHeader = (await cookies()).toString();
  if (!cookieHeader) return whenSignedOut ? whenSignedOut() : null;

  const res = await fetch(`${SERVER_API_URL}${path}`, {
    headers: { cookie: cookieHeader },
    cache: 'no-store',
  });
  if (res.status === 401 && whenSignedOut) return whenSignedOut();
  if (res.status === 401 || res.status === 403 || res.status === 404) return null;
  if (!res.ok) throw new Error(`The API answered ${res.status}.`);
  return (await res.json()) as T;
}
