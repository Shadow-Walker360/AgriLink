import './config/load-env';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'fs';
import { join } from 'path';
import * as express from 'express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadEnv } from './config/env';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: true });
  configureApp(app, env);
  serveWebApp(app);
  app.enableShutdownHooks();
  await app.listen(env.port, '0.0.0.0');
  new Logger('Bootstrap').log(`AgriLink API listening on port ${env.port}`);
}

/** When the built web app is present, this one process serves both the site and the API, so there is a single thing to deploy. */
function serveWebApp(app: NestExpressApplication): void {
  const dist = process.env.WEB_DIST ?? join(__dirname, '..', '..', 'web', 'dist');
  const index = join(dist, 'index.html');
  if (!existsSync(index)) return;
  const logger = new Logger('Web');
  app.use('/assets', express.static(join(dist, 'assets'), { immutable: true, maxAge: '365d', index: false }));
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path === '/api') return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  });
  logger.log(`Serving the web app from ${dist}`);
}

bootstrap().catch((err) => {
  console.error(err);
  process.exit(1);
});
