import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { Env } from './config/env';

/** Shared by main.ts and the test suite so tests exercise the same pipeline as production. */
export function configureApp(app: INestApplication, env: Env): void {
  const express = app as NestExpressApplication;
  if (env.trustProxy) express.set('trust proxy', 1);
  express.disable('x-powered-by');
  // Forcing HTTPS for sub-resources only makes sense where the site is served over HTTPS, which production must be.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // The landing page loads its photographs from Unsplash. Everything else stays on this site.
          'img-src': ["'self'", 'data:', 'https://images.unsplash.com'],
          'upgrade-insecure-requests': env.strict ? [] : null,
        },
      },
    }),
  );
  app.enableCors({ origin: env.corsOrigins.length ? env.corsOrigins : false, credentials: false });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
}
