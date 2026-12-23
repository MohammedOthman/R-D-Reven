const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF check. CORS only stops another site from reading a response: a plain
 * HTML form still arrives, and SameSite=Lax still sends the cookies when the
 * other site is a sibling subdomain. Browsers attach `Origin` to every such
 * post and pages cannot change it.
 *
 * No `Origin` means the caller is not a browser page (the web app's own
 * server-side session renewal, curl), so there is no ambient cookie to abuse.
 * The host comparison covers the single-domain deploy, where Next proxies
 * /api and passes the public host on; a form cannot set that header.
 */
export function isTrustedOrigin(
  method: string,
  headers: { origin?: string; host?: string; 'x-forwarded-host'?: string | string[] },
  webOrigin: string,
): boolean {
  if (SAFE_METHODS.has(method) || headers.origin === undefined) return true;
  if (!URL.canParse(headers.origin)) return false;
  const origin = new URL(headers.origin);
  if (origin.origin === new URL(webOrigin).origin) return true;
  return origin.host === headers.host || origin.host === headers['x-forwarded-host'];
}
