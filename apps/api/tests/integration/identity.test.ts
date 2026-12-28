import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { auditActions, hasTestDatabase, prisma } from './helpers';
import { boot, Browser, links, password } from './http-app';

const newEmail = () => `${randomUUID()}@example.test`;

// Password hashing is slow on purpose, and other suites share the CPU.
describe.skipIf(!hasTestDatabase)('Accounts, members and sessions', { timeout: 30_000 }, () => {
  let app: NestFastifyApplication;
  beforeAll(async () => {
    app = await boot({ mailConfigured: false });
  });
  afterAll(() => app?.close());

  async function signUp(email = newEmail()) {
    const browser = new Browser(app);
    const response = await browser.send('POST', '/auth/sign-up', { email, password, name: 'P' });
    expect(response.statusCode).toBe(201);
    return { browser, email, userId: response.json().user.id as string };
  }
  async function organization() {
    const owner = await signUp();
    const created = await owner.browser.send('POST', '/tenants', { name: `Org ${randomUUID()}` });
    return { ...owner, tenantId: created.json().tenant.id as string };
  }
  const invite = (by: Browser, tenantId: string, email: string, role: string) =>
    by.send('POST', `/tenants/${tenantId}/invitations`, { email, role });
  async function join(owner: Browser, tenantId: string, role: string) {
    const email = newEmail();
    expect((await invite(owner, tenantId, email, role)).statusCode).toBe(201);
    const browser = new Browser(app);
    const token = links.findLast((l) => l.email === email)!.token;
    const accepted = await browser.send('POST', '/auth/accept-invite', {
      token,
      name: role,
      password,
    });
    const userId = accepted.json().user.id as string;
    const membership = await prisma.membership.findFirstOrThrow({ where: { tenantId, userId } });
    return { browser, email, userId, membershipId: membership.id };
  }
  const change = (by: Browser, tenantId: string, membershipId: string, body: object) =>
    by.send('PATCH', `/tenants/${tenantId}/members/${membershipId}`, body);

  /** Runs `during` while this row is locked, so everything it starts queues behind the lock. */
  async function whileLocked<T>(table: 'users' | 'tenants', id: string, start: () => Promise<T>[]) {
    let started: Promise<T>[] = [];
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRawUnsafe(`SELECT 1 FROM "${table}" WHERE "id" = $1 FOR UPDATE`, id);
        started = start();
        await new Promise((resolve) => setTimeout(resolve, 400));
      },
      { timeout: 10_000 },
    );
    return Promise.all(started);
  }

  describe('who may manage an Owner', () => {
    it('lets an Admin manage everyone except Owners', async () => {
      const { browser: owner, userId, tenantId } = await organization();
      const admin = await join(owner, tenantId, 'ADMIN');
      const manager = await join(owner, tenantId, 'MANAGER');
      const founder = await prisma.membership.findFirstOrThrow({ where: { tenantId, userId } });

      const refused = await Promise.all([
        change(admin.browser, tenantId, admin.membershipId, { role: 'OWNER' }),
        change(admin.browser, tenantId, manager.membershipId, { role: 'OWNER' }),
        change(admin.browser, tenantId, founder.id, { role: 'MANAGER' }),
        change(admin.browser, tenantId, founder.id, { status: 'REMOVED' }),
        invite(admin.browser, tenantId, newEmail(), 'OWNER'),
      ]);
      expect(refused.map((r) => [r.statusCode, r.json().reason])).toEqual(
        refused.map(() => [403, 'identity.ownerOnly']),
      );

      const allowed = await Promise.all([
        change(admin.browser, tenantId, manager.membershipId, { role: 'ADMIN' }),
        invite(admin.browser, tenantId, newEmail(), 'ADMIN'),
      ]);
      expect(allowed.map((r) => r.statusCode)).toEqual([200, 201]);
      expect(
        (await change(owner, tenantId, admin.membershipId, { role: 'OWNER' })).statusCode,
      ).toBe(200);
    });

    it('judges the caller by the role they hold once the change is made', async () => {
      const { browser: owner, tenantId } = await organization();
      const second = await join(owner, tenantId, 'OWNER');
      const target = await join(owner, tenantId, 'MANAGER');
      // Both pass the route's guard as Owners; the demotion is first in the queue.
      const results = await whileLocked('tenants', tenantId, () => [
        change(owner, tenantId, second.membershipId, { role: 'MANAGER' }),
        new Promise((resolve) => setTimeout(resolve, 150)).then(() =>
          change(second.browser, tenantId, target.membershipId, { role: 'OWNER' }),
        ),
      ]);
      expect(results.map((r) => r.statusCode)).toEqual([200, 403]);
    });
  });

  describe('invitations', () => {
    it('gives the inviter the link only when no email can be sent', async () => {
      const { browser, tenantId } = await organization();
      const email = newEmail();
      const response = await invite(browser, tenantId, email, 'MANAGER');
      const { token } = links.findLast((l) => l.email === email)!;
      expect(response.json()).toEqual({
        invited: true,
        acceptUrl: expect.stringMatching(new RegExp(`/accept-invite\\?token=${token}$`)),
      });

      const withMail = await boot({ mailConfigured: true });
      try {
        const sender = new Browser(withMail);
        sender.cookies = { ...browser.cookies };
        expect((await invite(sender, tenantId, newEmail(), 'MANAGER')).json()).toEqual({
          invited: true,
        });
      } finally {
        await withMail.close();
      }
    });

    it('replaces an expired invitation, and still refuses a second live one', async () => {
      const { browser, tenantId } = await organization();
      const email = newEmail();
      await invite(browser, tenantId, email, 'MANAGER');
      const again = await invite(browser, tenantId, email, 'MANAGER');
      expect([again.statusCode, again.json().reason]).toEqual([409, 'identity.invitationPending']);

      const first = await prisma.invitation.findFirstOrThrow({ where: { tenantId, email } });
      await prisma.invitation.update({
        where: { id: first.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect((await invite(browser, tenantId, email, 'REVIEWER')).statusCode).toBe(201);
      expect((await prisma.invitation.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
        'REVOKED',
      );
      expect(await auditActions(first.id)).toEqual(['invitation_created', 'invitation_revoked']);
    });

    it('creates one invitation when the same person is invited twice at once', async () => {
      const { browser, tenantId } = await organization();
      const email = newEmail();
      const results = await whileLocked('tenants', tenantId, () => [
        invite(browser, tenantId, email, 'MANAGER'),
        invite(browser, tenantId, email, 'MANAGER'),
      ]);
      expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    });

    it('brings a removed member back at once with the new role', async () => {
      const { browser: owner, tenantId } = await organization();
      const member = await join(owner, tenantId, 'MANAGER');
      await change(owner, tenantId, member.membershipId, { status: 'REMOVED' });

      const response = await invite(owner, tenantId, member.email.toUpperCase(), 'REVIEWER');
      expect(response.statusCode).toBe(201);
      expect(response.json()).toEqual({ invited: true, restored: true });
      expect((await member.browser.send('GET', '/tenants/me')).json()).toMatchObject({
        tenant: { id: tenantId },
        role: 'REVIEWER',
      });
      expect(await auditActions(member.membershipId)).toContain('membership_restored');
      expect((await invite(owner, tenantId, member.email, 'REVIEWER')).statusCode).toBe(409);
    });

    it('does not take back someone who has joined another organization', async () => {
      const { browser: owner, tenantId } = await organization();
      const member = await join(owner, tenantId, 'MANAGER');
      await change(owner, tenantId, member.membershipId, { status: 'REMOVED' });
      await member.browser.send('POST', '/tenants', { name: 'Elsewhere' });

      const invited = await invite(owner, tenantId, member.email, 'MANAGER');
      expect([invited.statusCode, invited.json().reason]).toEqual([409, 'identity.hasAccount']);
      const patched = await change(owner, tenantId, member.membershipId, { status: 'ACTIVE' });
      expect([patched.statusCode, patched.json().reason]).toEqual([
        409,
        'identity.inAnotherOrganization',
      ]);
    });
  });

  it('tells a suspended member so, and keeps their place open', async () => {
    const { browser: owner, tenantId } = await organization();
    const { browser: manager, membershipId } = await join(owner, tenantId, 'MANAGER');
    const set = async (status: string) =>
      (await change(owner, tenantId, membershipId, { status })).statusCode;

    await set('SUSPENDED');
    const me = (await manager.send('GET', '/tenants/me')).json();
    expect(me).toMatchObject({ tenant: null, role: null, pausedIn: expect.any(String) });
    // Starting an organization would make reactivating them impossible.
    const attempt = await manager.send('POST', '/tenants', { name: 'My own' });
    expect(attempt.json().reason).toBe('identity.accessPaused');
    expect(await set('ACTIVE')).toBe(200);
    expect((await manager.send('GET', '/tenants/me')).json().role).toBe('MANAGER');

    await set('REMOVED');
    expect((await manager.send('GET', '/tenants/me')).json()).toEqual({ tenant: null, role: null });
    expect((await manager.send('POST', '/tenants', { name: 'My own' })).statusCode).toBe(201);
  });

  it('lists everyone who is or was a member in the directory, with their status', async () => {
    const { browser: owner, tenantId } = await organization();
    const removed = await join(owner, tenantId, 'MANAGER');
    const suspended = await join(owner, tenantId, 'REVIEWER');
    await change(owner, tenantId, removed.membershipId, { status: 'REMOVED' });
    await change(owner, tenantId, suspended.membershipId, { status: 'SUSPENDED' });
    const { members } = (await owner.send('GET', `/tenants/${tenantId}/members/directory`)).json();
    expect(members.map((m: { status: string }) => m.status)).toEqual([
      'ACTIVE',
      'REMOVED',
      'SUSPENDED',
    ]);
    expect(members[1]).toEqual({
      id: removed.userId,
      name: 'MANAGER',
      email: removed.email,
      role: 'MANAGER',
      status: 'REMOVED',
    });
  });

  describe('sessions', () => {
    const tokensOf = (userId: string) =>
      prisma.refreshToken.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
    const age = (userId: string) =>
      prisma.refreshToken.updateMany({
        where: { userId, revokedAt: { not: null } },
        data: { revokedAt: new Date(Date.now() - 5 * 60_000) },
      });

    it('keeps one session id through renewals', async () => {
      const { browser, userId } = await signUp();
      await browser.send('POST', '/auth/refresh');
      await browser.send('POST', '/auth/refresh');
      const tokens = await tokensOf(userId);
      expect(tokens).toHaveLength(3);
      expect(new Set(tokens.map((t) => t.sessionId)).size).toBe(1);
      expect(tokens.filter((t) => !t.revokedAt)).toHaveLength(1);
    });

    it('ends the session, and only that one, when an old token comes back', async () => {
      const { browser, email, userId } = await signUp();
      const otherDevice = new Browser(app);
      await otherDevice.send('POST', '/auth/sign-in', { email, password });
      const copy = new Browser(app);
      copy.cookies = { refresh_token: browser.cookies.refresh_token! };
      await browser.send('POST', '/auth/refresh');
      await age(userId);

      const warn = vi.spyOn(Logger.prototype, 'warn');
      expect((await copy.send('POST', '/auth/refresh')).statusCode).toBe(401);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(`user=${userId}`));
      expect(JSON.stringify(warn.mock.calls)).not.toContain(copy.cookies.refresh_token);
      warn.mockRestore();
      expect((await browser.send('POST', '/auth/refresh')).statusCode).toBe(401);
      expect((await otherDevice.send('POST', '/auth/refresh')).statusCode).toBe(200);
    });

    it('keeps a tab signed in when another tab’s renewal is slow to answer', async () => {
      const { browser, userId } = await signUp();
      const otherTab = new Browser(app);
      otherTab.cookies = { refresh_token: browser.cookies.refresh_token! };
      await browser.send('POST', '/auth/refresh');
      await prisma.refreshToken.updateMany({
        where: { userId, revokedAt: { not: null } },
        data: { revokedAt: new Date(Date.now() - 30_000) },
      });
      expect((await otherTab.send('POST', '/auth/refresh')).statusCode).toBe(200);
      expect((await browser.send('POST', '/auth/refresh')).statusCode).toBe(200);
    });

    it('signs out the whole session even when a long-replaced token is presented', async () => {
      const { browser, userId } = await signUp();
      const old = new Browser(app);
      old.cookies = { refresh_token: browser.cookies.refresh_token! };
      await browser.send('POST', '/auth/refresh');
      await browser.send('POST', '/auth/refresh');
      await age(userId);
      await old.send('POST', '/auth/sign-out');
      expect((await browser.send('POST', '/auth/refresh')).statusCode).toBe(401);
    });
  });

  describe('double clicks', () => {
    it('answers a double sign-up with one account and a conflict', async () => {
      const email = newEmail();
      const codes = await Promise.all(
        Array.from({ length: 4 }, async () => {
          const response = await new Browser(app).send('POST', '/auth/sign-up', {
            email,
            password,
            name: 'P',
          });
          return response.statusCode;
        }),
      );
      expect(codes.sort()).toEqual([201, 409, 409, 409]);
    });

    it('accepts an invitation once', async () => {
      const { browser, tenantId } = await organization();
      const email = newEmail();
      await invite(browser, tenantId, email, 'MANAGER');
      const { token } = links.findLast((l) => l.email === email)!;
      const accept = () =>
        new Browser(app).send('POST', '/auth/accept-invite', { token, name: 'P', password });
      const results = await Promise.all([accept(), accept(), accept()]);
      expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
    });

    it('lets one person accept only one of two invitations at once', async () => {
      const [a, b] = [await organization(), await organization()];
      const email = newEmail();
      await invite(a.browser, a.tenantId, email, 'MANAGER');
      await invite(b.browser, b.tenantId, email, 'MANAGER');
      const tokens = links.filter((l) => l.email === email).map((l) => l.token);
      const results = await Promise.all(
        tokens.map((token) =>
          new Browser(app).send('POST', '/auth/accept-invite', { token, name: 'P', password }),
        ),
      );
      expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    });

    it('creates one organization for a double click', async () => {
      const { browser, userId } = await signUp();
      const create = () => browser.send('POST', '/tenants', { name: 'Twice' });
      const results = await whileLocked('users', userId, () => [create(), create(), create()]);
      expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
      expect(await prisma.membership.count({ where: { userId } })).toBe(1);
    });

    it('gives organizations with Arabic names created at once a slug each', async () => {
      const people = await Promise.all(Array.from({ length: 8 }, () => signUp()));
      const results = await Promise.all(
        people.map(({ browser }) => browser.send('POST', '/tenants', { name: 'شركة الشمال' })),
      );
      expect(results.map((r) => r.statusCode)).toEqual(people.map(() => 201));
      expect(new Set(results.map((r) => r.json().tenant.slug)).size).toBe(8);
    });
  });

  describe('attempt limits', () => {
    const wrong = (browser: Browser, email: string) =>
      browser.send('POST', '/auth/sign-in', { email, password: 'wrong' });

    it('stops guessing after ten failures from one address, and says when to come back', async () => {
      const { email } = await signUp();
      const guesser = new Browser(app);
      const codes = await Promise.all(
        Array.from({ length: 12 }, async () => (await wrong(guesser, email)).statusCode),
      );
      expect(codes.filter((code) => code === 401)).toHaveLength(10);
      const blocked = await guesser.send('POST', '/auth/sign-in', { email, password });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json()).toMatchObject({
        code: 'TOO_MANY_REQUESTS',
        reason: 'identity.tooManyAttempts',
        retryable: true,
      });
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(800);
      // The owner, somewhere else, is not locked out.
      expect(
        (await new Browser(app).send('POST', '/auth/sign-in', { email, password })).statusCode,
      ).toBe(200);
    });

    it('starts the count again after a success', async () => {
      const { browser, email } = await signUp();
      for (let round = 0; round < 2; round++) {
        for (let i = 0; i < 9; i++) await wrong(browser, email);
        const ok = await browser.send('POST', '/auth/sign-in', { email, password });
        expect(ok.statusCode).toBe(200);
      }
    });

    it('sends at most five reset emails an hour to one address, without saying so', async () => {
      const { email } = await signUp();
      for (let i = 0; i < 7; i++) {
        const response = await new Browser(app).send('POST', '/auth/request-password-reset', {
          email,
        });
        expect(response.statusCode).toBe(204);
      }
      expect(links.filter((l) => l.email === email)).toHaveLength(5);
    });

    it('never limits renewing or ending a session', async () => {
      const { browser } = await signUp();
      const crowd = new Browser(app);
      crowd.address = browser.address;
      for (let i = 0; i < 101; i++) {
        await crowd.send('POST', '/auth/accept-invite', { token: 'none', name: 'P', password });
      }
      const limited = await crowd.send('POST', '/auth/accept-invite', {
        token: 'none',
        name: 'P',
        password,
      });
      expect(limited.statusCode).toBe(429);
      expect((await browser.send('POST', '/auth/refresh')).statusCode).toBe(200);
      expect((await browser.send('POST', '/auth/sign-out')).statusCode).toBe(204);
    });
  });

  it('takes as long to refuse an unknown account as a known one', async () => {
    const { email } = await signUp();
    const times = { known: [] as number[], unknown: [] as number[] };
    for (let i = 0; i < 9; i++) {
      for (const [kind, address] of [
        ['known', email],
        ['unknown', newEmail()],
      ] as const) {
        const startedAt = performance.now();
        const body = { email: address, password: 'wrong' };
        await new Browser(app).send('POST', '/auth/sign-in', body);
        times[kind].push(performance.now() - startedAt);
      }
    }
    const median = (values: number[]) => values.sort((a, b) => a - b)[4]!;
    // It was 65 ms against 2 ms. Anything near equal says nothing.
    expect(median(times.unknown)).toBeGreaterThan(median(times.known) / 2);
  });

  describe('malformed input', () => {
    it('is never answered with a 500', async () => {
      const { browser, tenantId } = await organization();
      const base = `/tenants/${tenantId}`;
      const deep = '['.repeat(20_000) + ']'.repeat(20_000);
      const json = { 'content-type': 'application/json' };
      const requests: [string, ...Parameters<Browser['send']>][] = [
        ['member id', 'PATCH', `${base}/members/not-an-id`, { role: 'ADMIN' }],
        ['NUL in a path', 'GET', `/tenants/%00/members`],
        ['NUL in an id', 'PATCH', `${base}/members/%00`, { role: 'ADMIN' }],
        ['NUL in a partner id', 'GET', `${base}/partners/a%00b`],
        ['bad escape', 'GET', `${base}/members/%zz`],
        ['NUL in a query', 'GET', `${base}/audit-events?objectId=%00`],
        ['NUL in a body', 'PATCH', base, { name: 'a\u0000b' }],
        ['half a surrogate pair', 'PATCH', base, '{"name":"a\\ud800b"}', json],
        ['repeated query', 'GET', `${base}/audit-events?objectId=a&objectId=b`],
        ['nested query', 'GET', `${base}/audit-events?cursor=a&cursor=b`],
        ['date', 'GET', `${base}/audit-events?from=garbage`],
        ['31 February', 'GET', `${base}/audit-events?from=2026-02-31`],
        ['year zero', 'GET', `${base}/audit-events?from=0000-01-01`],
        ['null role', 'PATCH', `${base}/members/x`, { role: null }],
        ['null name', 'PATCH', base, { name: null }],
        ['blank name', 'PATCH', base, { name: '   ' }],
        ['null time zone', 'PATCH', base, { timezone: null }],
        ['blank organization', 'POST', '/tenants', { name: ' ' }],
        ['array body', 'POST', '/auth/sign-in', []],
        ['array of bodies', 'POST', '/auth/sign-in', [{ email: 'a@b.co', password: 'x' }]],
        ['text body', 'POST', '/auth/sign-in', '"text"', json],
        ['null body', 'POST', '/auth/sign-in', 'null', json],
        ['broken JSON', 'POST', '/auth/sign-in', '{', json],
        ['deep JSON', 'POST', '/auth/sign-in', deep, json],
        ['deep field', 'POST', '/auth/sign-in', `{"email":${deep}}`, json],
        ['no body', 'POST', '/auth/reset-password'],
        ['blank person', 'POST', '/auth/sign-up', { email: newEmail(), password, name: '  ' }],
        ['missing tenant', 'GET', '/tenants/x/members'],
      ];
      const answers = await Promise.all(
        requests.map(async ([label, ...request]) => {
          const { statusCode } = await browser.send(...request);
          return [label, statusCode] as const;
        }),
      );
      expect(answers.filter(([, status]) => ![400, 403, 404].includes(status))).toEqual([]);
    });

    it('treats an unreadable limit or unknown cursor as the default or an empty page', async () => {
      const { browser, tenantId } = await organization();
      const list = (query: string) =>
        browser.send('GET', `/tenants/${tenantId}/audit-events?${query}`);
      for (const limit of ['abc', '-5', '1e999', '0', '']) {
        expect((await list(`limit=${limit}`)).statusCode, limit).toBe(200);
      }
      expect((await list('cursor=nope')).json()).toEqual({ events: [], nextCursor: null });
    });

    it('trims names before saving them', async () => {
      const { browser, tenantId } = await organization();
      const response = await browser.send('PATCH', `/tenants/${tenantId}`, { name: '  Reven  ' });
      expect(response.json().tenant.name).toBe('Reven');
    });
  });

  it('exports every audit event, past the old 5,000 limit', async () => {
    const { browser, tenantId } = await organization();
    // One shared timestamp: a page boundary inside it must not lose or repeat a row.
    const createdAt = new Date('2026-01-01T00:00:00Z');
    await prisma.auditEvent.createMany({
      data: Array.from({ length: 5_200 }, (_, n) => ({
        tenantId,
        action: 'bulk',
        objectType: 'Test',
        objectId: String(n),
        createdAt,
      })),
    });
    const csv = (
      await browser.send('GET', `/tenants/${tenantId}/audit-events/export.csv?action=bulk`)
    ).body;
    const ids = csv
      .split('\n')
      .slice(1)
      .map((line) => line.split(',')[4]);
    expect(ids).toHaveLength(5_200);
    expect(new Set(ids).size).toBe(5_200);
  });

  it('sends security headers with every answer', async () => {
    const browser = new Browser(app);
    for (const [method, url] of [
      ['GET', '/health'],
      ['GET', '/nowhere'],
      ['GET', '/auth/me'],
    ] as const) {
      const { headers } = await browser.send(method, url);
      expect(headers).toMatchObject({
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      });
      expect(headers['x-powered-by']).toBeUndefined();
    }
  });
});
