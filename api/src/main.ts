import './config/load-env';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'path';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadEnv } from './config/env';
import { DB, Database } from './db/db.module';
import { serveWebApp } from './web/serve-web';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: true });
  configureApp(app, env);
  serveWebApp(app, app.get<Database>(DB), {
    dist: process.env.CLIENT_DIST ?? join(__dirname, '..', '..', 'client', 'dist'),
    siteUrl: env.siteUrl,
    indexable: env.indexable,
  });
  app.enableShutdownHooks();
  await app.listen(env.port, '0.0.0.0');
  new Logger('Bootstrap').log(`AgriLink API listening on port ${env.port}`);
}

bootstrap().catch((err) => {
  console.error(err);
  process.exit(1);
});
