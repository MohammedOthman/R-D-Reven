import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ toString: () => 'access_token=session' }),
}));

vi.mock('next-intl/server', () => ({ getLocale: async () => 'ar' }));
vi.mock('@/src/i18n/navigation', () => ({
  redirect: ({ href, locale }: { href: string; locale: string }) => {
    throw new Error(`redirect ${href} ${locale}`);
  },
}));

import { getCurrentTenant } from '@/src/lib/tenant/session';
import { getInitiative, getInitiatives } from '@/src/lib/initiatives/session';

const answer = (status: number) =>
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status })));

afterEach(() => vi.unstubAllGlobals());

describe('server-side reads', () => {
  it('fails loudly when the API is broken instead of reporting an empty workspace', async () => {
    answer(500);
    await expect(getInitiatives('t')).rejects.toThrow();
    // This one used to send an existing owner to "create your organization".
    await expect(getCurrentTenant()).rejects.toThrow();
  });

  it.each([401, 403, 404])('treats %i as nothing to show', async (status) => {
    answer(status);
    await expect(getInitiative('t', 'i')).resolves.toBeNull();
  });

  it('sends someone whose session has ended to sign in, not to "no access"', async () => {
    answer(401);
    await expect(getCurrentTenant()).rejects.toThrow('redirect /sign-in ar');
    answer(403);
    await expect(getCurrentTenant()).resolves.toEqual({ tenant: null, role: null });
  });
});
