import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { runMigrations } from '../src/db/migrate';
import { parseDatabaseSsl, poolConfig } from '../src/db/pool-config';
import { DB, Database } from '../src/db/db.module';
import { serveWebApp, WebOptions } from '../src/web/serve-web';

/** The tests drop and rebuild the whole schema, so they refuse to run against anything that is not clearly a test database. */
export function assertTestDatabase(url: string | undefined): string {
  const name = url?.match(/\/([^/?]+)(\?|$)/)?.[1] ?? '';
  if (!url || !/test/i.test(name)) {
    throw new Error(
      `Refusing to run tests: DATABASE_URL must point at a database whose name contains "test" (got "${name}"). The tests erase everything in it.`,
    );
  }
  return url;
}

export interface TestContext {
  app: INestApplication;
  pool: Pool;
  http: () => ReturnType<typeof request>;
  close: () => Promise<void>;
}

export async function startApp(extraEnv: Record<string, string | undefined> = {}, web?: WebOptions): Promise<TestContext> {
  const url = assertTestDatabase(process.env.DATABASE_URL);
  const merged: Record<string, string | undefined> = {
    NODE_ENV: 'test',
    RATE_LIMIT_DISABLED: 'true',
    JWT_SECRET: 'test-secret-test-secret-test-secret-123',
    ...extraEnv,
  };
  for (const [key, value] of Object.entries(merged)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const ssl = parseDatabaseSsl(process.env.DATABASE_SSL);
  const pool = new Pool(poolConfig(url, ssl));
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await runMigrations(url, ssl);

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app, loadEnv());
  if (web) serveWebApp(app as NestExpressApplication, app.get<Database>(DB), web);
  await app.init();
  return {
    app,
    pool,
    http: () => request(app.getHttpServer()),
    close: async () => {
      await app.close();
      await pool.end();
    },
  };
}

let counter = 0;
export function phone(): string {
  counter += 1;
  return `07${String(10000000 + counter).slice(-8)}`;
}

export async function signUp(ctx: TestContext, role: 'FARMER' | 'BUYER', name = 'Test User') {
  const number = phone();
  const res = await ctx
    .http()
    .post('/api/v1/auth/register')
    .send({ fullName: name, phone: number, password: 'correct horse battery', role });
  if (res.status !== 201) throw new Error(`signUp failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { ...res.body, phone: number, auth: { Authorization: `Bearer ${res.body.accessToken}` } } as {
    user: { id: string; phone: string; role: string };
    accessToken: string;
    refreshToken: string;
    phone: string;
    auth: { Authorization: string };
  };
}
