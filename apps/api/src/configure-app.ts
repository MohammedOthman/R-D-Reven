import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import { randomUUID } from 'node:crypto';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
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

  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRequest', (request, reply, done) => {
      const correlationId =
        readCorrelationId(request.headers[CORRELATION_ID_HEADER]) ?? randomUUID();
      request.headers[CORRELATION_ID_HEADER] = correlationId;
      reply.header(CORRELATION_ID_HEADER, correlationId);
      if (!isTrustedOrigin(request.method, request.headers, webOrigin)) {
        void reply.status(403).send({
          code: 'FORBIDDEN',
          message: 'This request came from another site.',
          correlation_id: correlationId,
          retryable: false,
        });
        return;
      }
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
