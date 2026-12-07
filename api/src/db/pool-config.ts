import type { PoolConfig } from 'pg';

/**
 * How to talk to PostgreSQL:
 *  disable  plain connection (a database on the same machine or a private network)
 *  require  encrypted, without checking the server's certificate (common for hosted databases)
 *  verify   encrypted and the certificate is checked
 */
export type DatabaseSsl = 'disable' | 'require' | 'verify';

export function parseDatabaseSsl(value: string | undefined): DatabaseSsl {
  const v = (value ?? 'disable').trim().toLowerCase();
  if (v === 'disable' || v === 'require' || v === 'verify') return v;
  throw new Error('DATABASE_SSL must be disable, require or verify');
}

export function poolConfig(connectionString: string, ssl: DatabaseSsl): PoolConfig {
  if (ssl === 'disable') return { connectionString };
  return { connectionString, ssl: { rejectUnauthorized: ssl === 'verify' } };
}
