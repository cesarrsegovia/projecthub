import 'reflect-metadata';
import type { INestApplication, NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Application, NextFunction, Request, Response } from 'express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { AppConfigService } from './common/config/index.js';
import {
  GlobalExceptionFilter,
  createValidationPipe,
  requireJsonBody,
} from './common/errors/index.js';
import { registerHttpLogging } from './common/logging/index.js';

export function configureApp(app: INestApplication): INestApplication {
  const config = app.get(AppConfigService);
  const expressApp = app.getHttpAdapter().getInstance() as Application;
  expressApp.set('trust proxy', config.trustProxyHops);

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  registerHttpLogging(app);
  // After the logs, which also assign the id of the request.
  app.use(requireJsonBody);
  app.useLogger(app.get(Logger));
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(app.get(GlobalExceptionFilter));
  app.enableShutdownHooks();

  if (!config.isProduction) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('ProjectHub API')
      .setDescription('Multi-tenant project management API')
      .setVersion('0.1.0')
      .addCookieAuth('projecthub_session')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }

  return app;
}

export async function createApp(): Promise<INestApplication> {
  const options: Readonly<NestApplicationOptions> = {
    bufferLogs: true,
    abortOnError: false,
  };
  const app = await NestFactory.create(AppModule, options);
  return configureApp(app);
}
