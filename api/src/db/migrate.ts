import '../config/load-env';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { join } from 'path';
import { Pool } from 'pg';
import { DatabaseSsl, parseDatabaseSsl, poolConfig } from './pool-config';

export async function runMigrations(connectionString: string, ssl: DatabaseSsl = 'disable'): Promise<void> {
  const pool = new Pool({ ...poolConfig(connectionString, ssl), max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: join(__dirname, '..', '..', 'migrations') });
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set');
    process.exit(1);
  }
  runMigrations(url, parseDatabaseSsl(process.env.DATABASE_SSL))
    .then(() => console.log('Migrations applied'))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
