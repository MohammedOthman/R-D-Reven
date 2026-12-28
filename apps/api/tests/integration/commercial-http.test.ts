import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { hasTestDatabase } from './helpers';

process.env.JWT_ACCESS_SECRET ??= 'integration-test-secret-integration-test-secret';
process.env.WEB_ORIGIN ??= 'https://app.reven.test';

/** What only shows once a request has passed through the pipes, DTOs and error filter. */
describe.skipIf(!hasTestDatabase)(
  'Portfolio and commercial input over HTTP',
  { timeout: 30_000 },
  () => {
    let app: NestFastifyApplication;
    let cookies: Record<string, string>;
    let base: string;

    const send = async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => {
      const response = await app.inject({ method, url, payload, cookies });
      return { status: response.statusCode, body: response.json(), cookies: response.cookies };
    };

    beforeAll(async () => {
      const { AppModule } = await import('../../src/app.module');
      const { configureApp } = await import('../../src/configure-app');
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
      app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
        logger: false,
      });
      await configureApp(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();

      cookies = {};
      const signUp = await send('POST', '/auth/sign-up', {
        email: `${randomUUID()}@example.test`,
        password: 'Correct-horse-9-battery',
        name: 'Owner',
      });
      cookies = Object.fromEntries(signUp.cookies.map((c) => [c.name, c.value]));
      const { tenant } = (await send('POST', '/tenants', { name: `Org ${randomUUID()}` })).body;
      base = `/tenants/${tenant.id}`;
    });
    afterAll(() => app?.close());

    const partner = async () => {
      const { body } = await send('POST', `${base}/partners`, { legalName: `Co ${randomUUID()}` });
      return body.partner as { id: string; version: number };
    };

    it('trims partner names and refuses a blank one', async () => {
      const name = `Acme ${randomUUID()}`;
      const created = await send('POST', `${base}/partners`, { legalName: `  ${name} ` });
      expect(created).toMatchObject({ status: 201, body: { partner: { legalName: name } } });
      expect(
        await send('POST', `${base}/partners`, { legalName: name.toUpperCase() }),
      ).toMatchObject({
        status: 409,
        body: { reason: 'portfolio.duplicatePartner', params: { name } },
      });
      const { id, version } = await partner();
      for (const legalName of ['', ' \t ', '\u00a0', null]) {
        expect((await send('POST', `${base}/partners`, { legalName })).status).toBe(400);
        expect((await send('PATCH', `${base}/partners/${id}`, { version, legalName })).status).toBe(
          400,
        );
      }
    });

    it('refuses a NUL character anywhere in a request', async () => {
      expect(await send('POST', `${base}/partners`, { legalName: 'a\0b' })).toMatchObject({
        status: 400,
        body: {
          code: 'VALIDATION_FAILED',
          reason: 'common.unreadableText',
        },
      });
      const rule = await send('POST', `${base}/commercial-rules`, {
        name: 'R',
        type: 'ELIGIBILITY',
      });
      const version = (condition: object) =>
        send('POST', `${base}/commercial-rules/${rule.body.commercialRule.id}/versions`, {
          effectiveFrom: '2027-01-01',
          definition: { combinator: 'AND', conditions: [condition] },
        });
      expect((await version({ field: 'a', operator: 'eq', value: 'x\0' })).status).toBe(400);
      expect((await version({ field: 'a', operator: 'eq', value: 1, 'k\0': 1 })).status).toBe(400);
      expect((await version({ field: 'a', operator: 'eq', value: 'x' })).status).toBe(201);
      expect((await send('GET', `${base}/partners/a%00b`)).status).toBe(400);
    });

    it('answers values no column can hold, and dates that do not exist, with 400', async () => {
      const { id } = await partner();
      const tooBig = 99_999_999_999;
      const partnership = `${base}/partners/${id}/partnership`;
      expect((await send('POST', partnership, { nextReviewAt: '2027-02-31' })).status).toBe(400);
      expect((await send('POST', partnership, { nextReviewAt: '2027-02-28' })).status).toBe(201);
      const { agreement } = (
        await send('POST', `${base}/agreements`, {
          partnershipId: (await send('GET', partnership)).body.partnership.id,
        })
      ).body;
      const { commercialRule: rule } = (
        await send('POST', `${base}/commercial-rules`, { name: 'R', type: 'ELIGIBILITY' })
      ).body;
      const versions = `${base}/agreements/${agreement.id}/versions`;
      const ruleVersions = `${base}/commercial-rules/${rule.id}/versions`;
      const definition = {
        combinator: 'AND',
        conditions: [{ field: 'a', operator: 'eq', value: 1 }],
      };
      const { agreementVersion } = (await send('POST', versions, { effectiveFrom: '2027-01-01' }))
        .body;

      const refused: ['POST' | 'PATCH', string, object][] = [
        ['PATCH', `${base}/partners/${id}`, { version: tooBig }],
        ['PATCH', `${base}/partners/${id}`, { version: 1, domains: null }],
        ['PATCH', partnership, { version: tooBig }],
        ['PATCH', partnership, { version: 1, nextReviewAt: '2027-W10' }],
        ['PATCH', `${base}/agreements/${agreement.id}`, { version: tooBig }],
        ['POST', versions, { effectiveFrom: '2027-W10' }],
        ['POST', versions, { effectiveFrom: '2027-01-01', effectiveTo: '2027-02-30' }],
        ['PATCH', `${versions}/${agreementVersion.id}`, { version: 1, effectiveFrom: null }],
        ['PATCH', `${versions}/${agreementVersion.id}`, { version: tooBig }],
        ['POST', ruleVersions, { definition, effectiveFrom: '2027-01-01', precedence: tooBig }],
        ['POST', ruleVersions, { definition, effectiveFrom: '20270101' }],
        ['PATCH', `${base}/commercial-rules/${rule.id}`, { version: 1, name: null }],
      ];
      for (const [method, url, body] of refused) {
        expect([body, (await send(method, url, body)).status]).toEqual([body, 400]);
      }
    });
  },
);
