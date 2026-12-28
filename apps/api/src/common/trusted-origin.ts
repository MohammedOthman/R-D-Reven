const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

interface OriginHeaders {
  origin?: string;
  host?: string;
  'x-forwarded-host'?: string | string[];
  'sec-fetch-site'?: string | string[];
}

/**
 * CSRF check. CORS only stops another site from reading a response: a plain
 * HTML form still arrives, and SameSite=Lax still sends the cookies when the
 * other site is a sibling subdomain. Browsers attach `Origin` to every such
 * post and pages cannot change it.
 *
 * No `Origin` means the caller is not a browser page (the web app's own
 * server-side session renewal, curl), so there is no ambient cookie to abuse.
 * Otherwise the page must be the configured web app, or on the same origin as
 * the address it called, which is the single-domain deploy where Next proxies
 * /api. `Sec-Fetch-Site` answers that directly on HTTPS even when a proxy in
 * front rewrites the host; the host comparison covers browsers without it.
 * Pages can set neither header.
 */
export function isTrustedOrigin(
  method: string,
  headers: OriginHeaders,
  webOrigin: string,
): boolean {
  if (SAFE_METHODS.has(method) || headers.origin === undefined) return true;
  if (headers['sec-fetch-site'] === 'same-origin') return true;
  if (!URL.canParse(headers.origin)) return false;
  const origin = new URL(headers.origin);
  if (origin.origin === new URL(webOrigin).origin) return true;
  return origin.host === headers.host || origin.host === headers['x-forwarded-host'];
}
