import '../config/load-env';
import * as argon2 from 'argon2';
import { Pool } from 'pg';
import { normaliseKenyanPhone } from '../common/phone';
import { parseDatabaseSsl, poolConfig } from './pool-config';

/** Usage: npm run create-admin -- "Full Name" 0712345678 "a long password" */
async function main() {
  const [name, rawPhone, password] = process.argv.slice(2);
  const phone = rawPhone ? normaliseKenyanPhone(rawPhone) : null;
  if (!name || !phone || !password || password.length < 12) {
    console.error('Usage: npm run create-admin -- "Full Name" 0712345678 "password of at least 12 characters"');
    process.exit(1);
  }
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set');
    process.exit(1);
  }
  const pool = new Pool(poolConfig(process.env.DATABASE_URL, parseDatabaseSsl(process.env.DATABASE_SSL)));
  try {
    const hash = await argon2.hash(password, { type: argon2.argon2id });
    const { rows } = await pool.query(
      `INSERT INTO users (full_name, phone, password_hash, role, verification) VALUES ($1, $2, $3, 'ADMIN', 'VERIFIED')
       ON CONFLICT (phone) DO NOTHING RETURNING id`,
      [name, phone, hash],
    );
    console.log(rows.length ? `Administrator created for ${phone}` : `A user with ${phone} already exists; nothing changed`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
