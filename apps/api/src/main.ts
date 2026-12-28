import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';
import type { Env } from './common/config/env.validation';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter());

  const config = app.get(ConfigService<Env, true>);

  await configureApp(app);
  // On SIGTERM, close the server first: requests already accepted are answered.
  app.enableShutdownHooks();

  const docs =
    config.get('NODE_ENV', { infer: true }) !== 'production' ||
    config.get('API_DOCS', { infer: true });
  if (docs) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Reven API')
      .setDescription('Reven — Partnership Operations & Intelligence. Internal API reference.')
      .setVersion('0.0.0')
      .build();
    SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swaggerConfig));
  }

  const port = config.get('API_PORT', { infer: true });
  await app.listen(port, '0.0.0.0');
  // eslint-disable-next-line no-console
  console.log(`Reven API listening on http://localhost:${port}${docs ? ' (docs at /docs)' : ''}`);
}

void bootstrap();
