// Used by next.config.ts and proxy.ts, so nothing here may depend on a request.

const development = process.env.NODE_ENV === 'development';

/** In local development the browser calls the API on its own port. */
function apiOrigin(): string {
  const url = process.env.NEXT_PUBLIC_API_URL;
  return url && URL.canParse(url) ? ` ${new URL(url).origin}` : '';
}

/**
 * With a nonce, only scripts Next itself put on this page run. That is what
 * proxy.ts sends with every page. Next can add a nonce only while rendering
 * for a request, so the little it renders ahead of time and serves without
 * the proxy (a not-found or crash page) gets the policy without one, where
 * inline scripts have to be allowed. What still holds there: no script from
 * another site, no eval, no plugins, no foreign <base> or form target, and no
 * framing.
 */
export function contentSecurityPolicy(nonce?: string): string {
  const scripts = nonce ? `'nonce-${nonce}' 'strict-dynamic'` : "'unsafe-inline'";
  return [
    "default-src 'self'",
    // React rebuilds server stack traces with eval, in development only.
    `script-src 'self' ${scripts}${development ? " 'unsafe-eval'" : ''}`,
    // Style attributes are rendered on the server throughout the app.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${apiOrigin()}${development ? ' ws:' : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export const SECURITY_HEADERS = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy() },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Reset and invitation links carry their token in the address.
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  ...(process.env.NODE_ENV === 'production'
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]
    : []),
];
