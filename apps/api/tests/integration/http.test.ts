import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { createWorkspace, hasTestDatabase, outcomes, prisma } from './helpers';

const WEB_ORIGIN = 'https://app.reven.test';
process.env.JWT_ACCESS_SECRET ??= 'integration-test-secret-integration-test-secret';
process.env.WEB_ORIGIN = WEB_ORIGIN;

const links: { email: string; token: string }[] = [];
const capture = (email: string, url: string) =>
  links.push({ email, token: new URL(url).searchParams.get('token')! });

async function boot(pilot: boolean): Promise<NestFastifyApplication> {
  process.env.PILOT_AUTO_LOGIN = String(pilot);
  // Loaded after the environment above is in place: ConfigModule validates it on import.
  vi.resetModules();
  const { AppModule } = await import('../../src/app.module');
  const { configureApp } = await import('../../src/configure-app');
  const { MailerService } = await import('../../src/modules/identity-tenant/mail/mailer.service');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailerService)
    .useValue({ sendPasswordResetEmail: capture, sendInvitationEmail: capture })
    .compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

class Browser {
  cookies: Record<string, string> = {};
  constructor(private readonly app: NestFastifyApplication) {}

  async send(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    payload?: object | string,
    headers: Record<string, string> = {},
  ) {
    const response = await this.app.inject({
      method,
      url,
      payload,
      headers,
      cookies: { ...this.cookies },
    });
    for (const { name, value } of response.cookies) {
      if (value) this.cookies[name] = value;
      else delete this.cookies[name];
    }
    return response;
  }
}

const password = 'Correct-horse-9-battery';

describe.skipIf(!hasTestDatabase)('HTTP API against Postgres', () => {
  let app: NestFastifyApplication;
  beforeAll(async () => {
    app = await boot(false);
  });
  afterAll(() => app?.close());

  async function signUp() {
    const browser = new Browser(app);
    const email = `${randomUUID()}@example.test`;
    expect(
      (await browser.send('POST', '/auth/sign-up', { email, password, name: 'Person' })).statusCode,
    ).toBe(201);
    return { browser, email };
  }
  async function signUpWithOrg() {
    const { browser, email } = await signUp();
    const created = await browser.send('POST', '/tenants', { name: `Org ${randomUUID()}` });
    return { browser, email, tenantId: created.json().tenant.id as string };
  }
  async function join(owner: Browser, tenantId: string, role: string) {
    const email = `${randomUUID()}@example.test`;
    await owner.send('POST', `/tenants/${tenantId}/invitations`, { email, role });
    const token = links.findLast((l) => l.email === email)!.token;
    const browser = new Browser(app);
    await browser.send('POST', '/auth/accept-invite', { token, name: role, password });
    return browser;
  }

  describe('password reset', () => {
    it('invalidates every other outstanding link once one is used', async () => {
      const { browser, email } = await signUp();
      await browser.send('POST', '/auth/request-password-reset', { email });
      await browser.send('POST', '/auth/request-password-reset', { email });
      const [older, newer] = links.filter((l) => l.email === email).map((l) => l.token);
      const reset = (token: string, newPassword: string) =>
        browser.send('POST', '/auth/reset-password', { token, newPassword });

      expect((await reset(newer!, 'Chosen-by-the-owner-1')).statusCode).toBe(204);
      expect((await reset(older!, 'Chosen-by-someone-else-1')).statusCode).toBe(401);
      expect(
        (await browser.send('POST', '/auth/sign-in', { email, password: 'Chosen-by-the-owner-1' }))
          .statusCode,
      ).toBe(200);
    });

    it('lets one link be redeemed once, even when submitted twice at the same time', async () => {
      const { browser, email } = await signUp();
      await browser.send('POST', '/auth/request-password-reset', { email });
      const { token } = links.findLast((l) => l.email === email)!;
      const codes = await Promise.all(
        ['First-password-123', 'Second-password-123'].map(
          async (newPassword) =>
            (await browser.send('POST', '/auth/reset-password', { token, newPassword })).statusCode,
        ),
      );
      expect(codes.sort()).toEqual([204, 401]);
    });
  });

  describe('sessions', () => {
    it('signs out with only a refresh token left, and really ends the session', async () => {
      const { browser } = await signUp();
      delete browser.cookies.access_token;
      const refreshToken = browser.cookies.refresh_token!;
      expect((await browser.send('POST', '/auth/sign-out')).statusCode).toBe(204);
      expect(browser.cookies).toEqual({});

      const replay = new Browser(app);
      replay.cookies.refresh_token = refreshToken;
      expect((await replay.send('POST', '/auth/refresh')).statusCode).toBe(401);
    });

    it('keeps every tab signed in when several renew with the same token at once', async () => {
      const { browser } = await signUp();
      const refreshToken = browser.cookies.refresh_token!;
      const tabs = await Promise.all(
        Array.from({ length: 6 }, async () => {
          const tab = new Browser(app);
          tab.cookies.refresh_token = refreshToken;
          return (await tab.send('POST', '/auth/refresh')).statusCode;
        }),
      );
      expect(tabs).toEqual([200, 200, 200, 200, 200, 200]);
    });

    it('refuses a rotated token once the grace period is over', async () => {
      const { browser } = await signUp();
      const old = browser.cookies.refresh_token!;
      expect((await browser.send('POST', '/auth/refresh')).statusCode).toBe(200);
      const user = (await browser.send('GET', '/auth/me')).json().user;
      const minuteAgo = new Date(Date.now() - 60_000);
      const rotated = await prisma.refreshToken.findFirstOrThrow({
        where: { userId: user.id, revokedAt: { not: null } },
      });
      await prisma.refreshToken.updateMany({
        where: { userId: user.id, createdAt: rotated.revokedAt! },
        data: { createdAt: minuteAgo },
      });
      await prisma.refreshToken.update({
        where: { id: rotated.id },
        data: { revokedAt: minuteAgo },
      });
      const replay = new Browser(app);
      replay.cookies.refresh_token = old;
      expect((await replay.send('POST', '/auth/refresh')).statusCode).toBe(401);
    });

    it('ends a session that keeps refreshing while the password is being reset', async () => {
      for (let round = 0; round < 8; round++) {
        const { browser: thief, email } = await signUp();
        const owner = new Browser(app);
        await owner.send('POST', '/auth/request-password-reset', { email });
        const { token } = links.findLast((l) => l.email === email)!;
        let resetDone = false;
        const looping = (async () => {
          while (!resetDone) await thief.send('POST', '/auth/refresh');
        })();
        const reset = await owner.send('POST', '/auth/reset-password', {
          token,
          newPassword: 'Chosen-by-the-owner-1',
        });
        resetDone = true;
        await looping;
        expect(reset.statusCode).toBe(204);
        expect((await thief.send('POST', '/auth/refresh')).statusCode).toBe(401);
      }
    });

    it('signs out every tab that renewed together, whichever token is presented', async () => {
      for (const presented of ['original', 'renewed'] as const) {
        const { browser } = await signUp();
        const original = browser.cookies.refresh_token!;
        const tabs = await Promise.all(
          Array.from({ length: 3 }, async () => {
            const tab = new Browser(app);
            tab.cookies.refresh_token = original;
            await tab.send('POST', '/auth/refresh');
            return tab;
          }),
        );
        const signingOut = new Browser(app);
        signingOut.cookies.refresh_token =
          presented === 'original' ? original : tabs[1]!.cookies.refresh_token!;
        expect((await signingOut.send('POST', '/auth/sign-out')).statusCode).toBe(204);
        for (const tab of tabs) {
          expect((await tab.send('POST', '/auth/refresh')).statusCode, presented).toBe(401);
        }
      }
    });

    it('refuses a just-rotated token once the session it became has signed out', async () => {
      const { browser } = await signUp();
      const old = browser.cookies.refresh_token!;
      await browser.send('POST', '/auth/refresh');
      await browser.send('POST', '/auth/sign-out');
      const replay = new Browser(app);
      replay.cookies.refresh_token = old;
      expect((await replay.send('POST', '/auth/refresh')).statusCode).toBe(401);
    });
  });

  describe('cross-origin requests', () => {
    const form = { 'content-type': 'application/x-www-form-urlencoded' };

    it('refuses state changes posted from another site', async () => {
      const { browser, tenantId, email } = await signUpWithOrg();
      const invite = `/tenants/${tenantId}/invitations`;
      for (const origin of ['https://evil.reven.test', 'null']) {
        const forged = await browser.send('POST', invite, 'email=x%40evil.test&role=OWNER', {
          ...form,
          origin,
        });
        expect(forged.statusCode, origin).toBe(403);
      }
      const login = await new Browser(app).send(
        'POST',
        '/auth/sign-in',
        `email=${encodeURIComponent(email)}&password=${password}`,
        { ...form, origin: 'https://evil.reven.test' },
      );
      expect(login.statusCode).toBe(403);
      expect(login.cookies).toEqual([]);
    });

    it('accepts the web app, a same-origin proxy and server-side calls', async () => {
      const { browser } = await signUp();
      const refresh = (headers: Record<string, string>) =>
        browser.send('POST', '/auth/refresh', undefined, headers);
      expect((await refresh({ origin: WEB_ORIGIN })).statusCode).toBe(200);
      expect(
        (
          await refresh({
            origin: 'https://pilot.example.net',
            'x-forwarded-host': 'pilot.example.net',
          })
        ).statusCode,
      ).toBe(200);
      expect((await refresh({})).statusCode).toBe(200);
      // A proxy that hides the public host: the browser still says who is asking.
      expect(
        (await refresh({ origin: 'https://pilot.example.net', 'sec-fetch-site': 'same-origin' }))
          .statusCode,
      ).toBe(200);
      expect(
        (await refresh({ origin: 'https://evil.example.net', 'sec-fetch-site': 'same-site' }))
          .statusCode,
      ).toBe(403);
    });
  });

  it('always leaves an organization with an owner', async () => {
    const { MembersService } =
      await import('../../src/modules/identity-tenant/members/members.service');
    const members = new MembersService();
    for (let round = 0; round < 5; round++) {
      const ws = await createWorkspace();
      const second = await ws.member('OWNER');
      const stepDown = (m: { id: string; membershipId: string }) =>
        members.update(ws.tenantId, m.membershipId, { role: 'MANAGER' }, m.id);
      const { fulfilled } = outcomes(
        await Promise.allSettled([stepDown(ws.owner), stepDown(second)]),
      );
      expect(fulfilled).toBe(1);
    }
  });

  it('lets a reviewer approve agreement and rule versions but not draft them', async () => {
    const { browser: owner, tenantId } = await signUpWithOrg();
    const reviewer = await join(owner, tenantId, 'REVIEWER');
    const missing = randomUUID();
    const definition = {
      combinator: 'AND',
      conditions: [{ field: 'a', operator: 'eq', value: 1 }],
    };
    for (const [path, body] of [
      [`agreements/${missing}/versions`, { effectiveFrom: '2027-01-01' }],
      [`commercial-rules/${missing}/versions`, { effectiveFrom: '2027-01-01', definition }],
    ] as const) {
      const url = `/tenants/${tenantId}/${path}`;
      expect((await reviewer.send('POST', url, body)).statusCode).toBe(403);
      expect((await owner.send('POST', url, body)).statusCode).toBe(404);
    }
  });

  it('caps rule size, so testing a rule cannot stall the API', async () => {
    const { browser, tenantId } = await signUpWithOrg();
    const rule = (
      await browser.send('POST', `/tenants/${tenantId}/commercial-rules`, {
        name: 'Rule',
        type: 'ELIGIBILITY',
      })
    ).json().commercialRule;
    const versions = `/tenants/${tenantId}/commercial-rules/${rule.id}/versions`;
    const conditions = (n: number) => ({
      effectiveFrom: '2027-01-01',
      definition: {
        combinator: 'AND',
        conditions: Array.from({ length: n }, () => ({ field: 'a', operator: 'eq', value: 1 })),
      },
    });
    expect((await browser.send('POST', versions, conditions(51))).statusCode).toBe(422);
    const version = (await browser.send('POST', versions, conditions(50))).json()
      .commercialRuleVersion;
    const cases = Array.from({ length: 51 }, () => ({ input: { a: 1 }, expectedResult: true }));
    const run = (n: number) =>
      browser.send('POST', `${versions}/${version.id}/test`, { cases: cases.slice(0, n) });
    expect((await run(51)).statusCode).toBe(400);
    expect((await run(50)).statusCode).toBeLessThan(300);
  });

  it('answers an oversized or mis-encoded import with a reason, and serves Arabic file names', async () => {
    const { browser, tenantId } = await signUpWithOrg();
    const upload = async (name: string, content: string | Uint8Array<ArrayBuffer>) => {
      const body = new FormData();
      body.append('file', new Blob([content], { type: 'text/csv' }), name);
      const encoded = new Response(body);
      return browser.send(
        'POST',
        `/tenants/${tenantId}/imports`,
        Buffer.from(await encoded.arrayBuffer()) as unknown as object,
        { 'content-type': encoded.headers.get('content-type')! },
      );
    };
    const tooBig = await upload('big.csv', `N\n${'a\n'.repeat(1_100_000)}`);
    expect(tooBig.statusCode).toBe(413);
    expect(tooBig.json().code).toBe('PAYLOAD_TOO_LARGE');

    // "شركة" in Windows-1256.
    const legacy = await upload('w.csv', new Uint8Array([0x4e, 0x0a, 0xd4, 0xd1, 0xdf, 0xc9]));
    expect(legacy.statusCode).toBe(422);
    expect(legacy.json().message).toContain('UTF-8');

    const { batch } = (await upload('شركاء.csv', 'اسم,نطاق\n,x.com\n')).json();
    await browser.send('PATCH', `/tenants/${tenantId}/imports/${batch.id}/mapping`, {
      version: batch.version,
      mapping: { legalName: 'اسم' },
    });
    const rejected = await browser.send(
      'GET',
      `/tenants/${tenantId}/imports/${batch.id}/rejected.csv`,
    );
    expect(rejected.statusCode).toBe(200);
    expect(rejected.headers['content-disposition']).toContain(
      encodeURIComponent('شركاء-rejected.csv'),
    );
  });

  it('accepts only real time zones, and survives a bad one already stored', async () => {
    const { browser, tenantId } = await signUpWithOrg();
    const set = (timezone: string) =>
      browser.send('PATCH', `/tenants/${tenantId}`, { timezone }).then((r) => r.statusCode);
    expect(await set('Riyadh')).toBe(400);
    expect(await set('Africa/Cairo')).toBe(200);
    await prisma.tenant.update({ where: { id: tenantId }, data: { timezone: 'Riyadh' } });
    expect((await browser.send('GET', `/tenants/${tenantId}/dashboard`)).statusCode).toBe(200);
  });

  it('reports ready only when the schema is up to date', async () => {
    const browser = new Browser(app);
    expect((await browser.send('GET', '/health/ready')).statusCode).toBe(200);
    const { pendingMigrations } = await import('../../src/health/pending-migrations');
    expect(await pendingMigrations()).toEqual([]);
    expect(await pendingMigrations(async () => ['20990101000000_not_applied'])).toEqual([
      '20990101000000_not_applied',
    ]);
  });
});

describe.skipIf(!hasTestDatabase)('Pilot mode over HTTP', () => {
  let app: NestFastifyApplication;
  beforeAll(async () => {
    app = await boot(true);
  });
  afterAll(() => app?.close());

  it('does not let a visitor change the shared team or organization', async () => {
    const browser = new Browser(app);
    expect((await browser.send('POST', '/auth/pilot-session')).statusCode).toBe(200);
    const tenantId = (await browser.send('GET', '/tenants/me')).json().tenant.id as string;
    const { members } = (await browser.send('GET', `/tenants/${tenantId}/members`)).json();
    const reviewer = members.find((m: { role: string }) => m.role === 'REVIEWER');
    const base = `/tenants/${tenantId}`;
    const attempts = [
      browser.send('PATCH', `${base}/members/${reviewer.id}`, { role: 'REVIEWER' }),
      browser.send('POST', `${base}/invitations`, { email: 'a@example.test', role: 'ADMIN' }),
      browser.send('PATCH', base, { name: 'Reven Pilot' }),
    ];
    expect((await Promise.all(attempts)).map((r) => r.statusCode)).toEqual([403, 403, 403]);
  });
});
