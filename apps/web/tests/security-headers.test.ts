// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const { intl } = vi.hoisted(() => ({ intl: vi.fn() }));
vi.mock('next-intl/middleware', () => ({ default: () => intl }));

const directive = (policy: string | null | undefined, name: string) =>
  policy?.split('; ').find((part) => part.startsWith(name));

async function visit(path: string) {
  const { default: proxy } = await import('../proxy');
  const response = await proxy(
    new NextRequest(`https://app.example${path}`, { headers: { cookie: 'access_token=x' } }),
  );
  const seenByNext = intl.mock.lastCall?.[0] as NextRequest;
  return {
    sent: response.headers.get('content-security-policy'),
    seenByNext: seenByNext.headers.get('content-security-policy'),
    cookie: seenByNext.cookies.get('access_token')?.value,
  };
}

describe('security headers', () => {
  beforeEach(() => {
    vi.resetModules();
    intl.mockImplementation(() => NextResponse.next());
  });
  afterEach(() => vi.unstubAllEnvs());

  it('gives each page view a nonce of its own, and tells Next which', async () => {
    const [first, second, ...rest] = [
      await visit('/en/workspace'),
      await visit('/ar/reviews/some-id'),
      await visit('/ar'),
      await visit('/en/sign-in'),
    ];
    for (const page of [first, second, ...rest]) {
      expect(directive(page.sent, 'script-src')).toMatch(
        /^script-src 'self' 'nonce-[\w-]{36}' 'strict-dynamic'$/,
      );
      expect(page.seenByNext).toBe(page.sent);
      expect(page.cookie).toBe('x');
    }
    expect(first?.sent).not.toBe(second?.sent);
  });

  it('never allows eval in production, or framing anywhere', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const { contentSecurityPolicy, SECURITY_HEADERS } = await import('@/src/lib/security-headers');
    for (const policy of [contentSecurityPolicy(), contentSecurityPolicy('n')]) {
      expect(policy).not.toContain('unsafe-eval');
      expect(directive(policy, 'frame-ancestors')).toBe("frame-ancestors 'none'");
    }
    expect(contentSecurityPolicy('n')).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(SECURITY_HEADERS.map(({ key }) => key)).toContain('Strict-Transport-Security');
  });

  it('lets local development reach the API on its own port', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://localhost:4000/v1');
    const { contentSecurityPolicy } = await import('@/src/lib/security-headers');
    expect(directive(contentSecurityPolicy(), 'connect-src')).toBe(
      "connect-src 'self' http://localhost:4000",
    );
  });
});
