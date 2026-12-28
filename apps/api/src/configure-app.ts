import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import { randomUUID } from 'node:crypto';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { assertReadableRequest } from './common/readable-request';
import { isTrustedOrigin } from './common/trusted-origin';
import { CORRELATION_ID_HEADER, readCorrelationId } from './common/correlation-id';
import { validationExceptionFactory } from './common/validation-exception-factory';
import { MAX_IMPORT_FILE_SIZE_BYTES } from './modules/portfolio/imports/imports.constants';
import type { Env } from './common/config/env.validation';

/** Everything that shapes a request or response, shared by main.ts and the HTTP integration tests. */
export async function configureApp(app: NestFastifyApplication): Promise<void> {
  const config = app.get(ConfigService<Env, true>);
  const webOrigin = config.get('WEB_ORIGIN', { infer: true });

  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, {
    limits: { fileSize: MAX_IMPORT_FILE_SIZE_BYTES, files: 1 },
  });

  const production = config.get('NODE_ENV', { infer: true }) === 'production';
  const server = app.getHttpAdapter().getInstance();
  server.addHook('onRequest', (request, reply, done) => {
    const correlationId = readCorrelationId(request.headers[CORRELATION_ID_HEADER]) ?? randomUUID();
    request.headers[CORRELATION_ID_HEADER] = correlationId;
    reply.header(CORRELATION_ID_HEADER, correlationId);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    // Nothing the API returns is a page, except the Swagger reference.
    reply.header(
      'Content-Security-Policy',
      `${request.url.startsWith('/docs') ? '' : "default-src 'none'; "}frame-ancestors 'none'`,
    );
    if (production) reply.header('Strict-Transport-Security', 'max-age=31536000');
    if (!isTrustedOrigin(request.method, request.headers, webOrigin)) {
      void reply.status(403).send({
        code: 'FORBIDDEN',
        message: 'This request came from another site.',
        reason: 'common.anotherSite',
        correlation_id: correlationId,
        retryable: false,
      });
      return;
    }
    done();
  });
  server.addHook('preValidation', (request, _reply, done) => {
    assertReadableRequest(request);
    done();
  });

  app.enableCors({
    origin: webOrigin,
    credentials: true,
    // @fastify/cors defaults to GET,HEAD,POST only — every PATCH/DELETE
    // route (tenant settings, member/role updates, revoking an invitation)
    // would otherwise fail CORS preflight from a browser while working fine
    // from curl, which never enforces CORS at all. Caught by live browser
    // QA, not by any automated test — see docs/DECISIONS.md.
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );

  app.useGlobalFilters(new HttpExceptionFilter());
}
