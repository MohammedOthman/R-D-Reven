import 'reflect-metadata';
import { randomInt } from 'node:crypto';
import { vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';

export const WEB_ORIGIN = 'https://app.reven.test';
process.env.JWT_ACCESS_SECRET ??= 'integration-test-secret-integration-test-secret';
process.env.WEB_ORIGIN = WEB_ORIGIN;

/** Every link the app would have emailed, newest last. */
export const links: { email: string; token: string }[] = [];
const capture = (email: string, url: string) =>
  links.push({ email, token: new URL(url).searchParams.get('token')! });

/** The whole API behind its real HTTP pipeline, on whatever database helpers.ts selected. */
export async function boot({
  pilot = false,
  mailConfigured = true,
}: { pilot?: boolean; mailConfigured?: boolean } = {}): Promise<NestFastifyApplication> {
  process.env.PILOT_AUTO_LOGIN = String(pilot);
  // Loaded after the environment above is in place: ConfigModule validates it on import.
  vi.resetModules();
  const { AppModule } = await import('../../src/app.module');
  const { configureApp } = await import('../../src/configure-app');
  const { MailerService } = await import('../../src/modules/identity-tenant/mail/mailer.service');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailerService)
    .useValue({
      isConfigured: mailConfigured,
      sendPasswordResetEmail: capture,
      sendInvitationEmail: capture,
    })
    .compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

/** Each browser has an address of its own, so a suite never trips the attempt limits by accident. */
export class Browser {
  cookies: Record<string, string> = {};
  address = `203.${randomInt(1, 255)}.${randomInt(1, 255)}.${randomInt(1, 255)}`;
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
      headers: { 'x-forwarded-for': this.address, ...headers },
      cookies: { ...this.cookies },
    });
    for (const { name, value } of response.cookies) {
      if (value) this.cookies[name] = value;
      else delete this.cookies[name];
    }
    return response;
  }
}

export const password = 'Correct-horse-9-battery';
