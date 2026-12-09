import '../config/load-env';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { Pool } from 'pg';
import { parseDatabaseSsl, poolConfig } from './pool-config';

/**
 * Fills an empty copy of AgriLink with a few clearly labelled demo people and produce, so a visitor or marker
 * has something to look at. It never touches real accounts and creates no orders or money records.
 *
 *   npm run seed-demo -- --password "something long"        add the demo data
 *   npm run seed-demo -- --remove                             take it out again
 *
 * Without --password a random one is generated and printed once.
 */

const DEMO_PHONES = {
  farmers: ['+254700100001', '+254700100002', '+254700100003'],
  buyers: ['+254700100101', '+254700100102'],
};

const FARMERS = [
  { name: 'Demo Farmer: Grace Jepkemoi', county: 'Nandi', subCounty: 'Chesumei' },
  { name: 'Demo Farmer: Peter Kiprop', county: 'Uasin Gishu', subCounty: 'Moiben' },
  { name: 'Demo Farmer: Mary Chepkoech', county: 'Trans Nzoia', subCounty: 'Kiminini' },
];
const BUYERS = ['Demo Buyer: Kapsoya Greengrocers', 'Demo Buyer: Eldoret Hotels Ltd'];

const LISTINGS: Array<[number, string, string, number, number, string]> = [
  [0, 'Irish potato', 'A', 2000, 48, 'Washed and packed in 50 kg bags.'],
  [0, 'Beans', 'B', 600, 130, 'Rosecoco beans, dry and sorted.'],
  [0, 'Kale (sukuma wiki)', 'A', 300, 35, 'Cut fresh each morning.'],
  [1, 'Maize', 'A', 5000, 52, 'Dry shelled maize, moisture checked.'],
  [1, 'Wheat', 'A', 3000, 60, 'Harvested this week.'],
  [1, 'Irish potato', 'B', 1500, 42, 'Mixed sizes, good for processing.'],
  [1, 'Onions', 'A', 800, 70, 'Red onions, well dried.'],
  [2, 'Tomatoes', 'A', 700, 65, 'Firm, picked at the right stage for transport.'],
  [2, 'Cabbage', 'A', 1200, 25, 'Large heads.'],
  [2, 'Avocado', 'A', 900, 90, 'Hass, ready in a week.'],
  [2, 'Maize', 'B', 4000, 48, 'Slightly mixed grade, priced to move.'],
];

async function main() {
  const args = process.argv.slice(2);
  const remove = args.includes('--remove');
  const passwordIndex = args.indexOf('--password');
  const password = passwordIndex >= 0 ? args[passwordIndex + 1] : undefined;

  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  if (process.env.NODE_ENV === 'production' && !args.includes('--allow-production')) {
    throw new Error('Refusing to add demo data to a production database. Add --allow-production if this really is a demonstration site.');
  }
  if (password !== undefined && password.length < 12) throw new Error('--password must be at least 12 characters');

  const pool = new Pool(poolConfig(process.env.DATABASE_URL, parseDatabaseSsl(process.env.DATABASE_SSL)));
  const phones = [...DEMO_PHONES.farmers, ...DEMO_PHONES.buyers];
  try {
    if (remove) {
      const { rows } = await pool.query('SELECT id FROM users WHERE phone = ANY($1)', [phones]);
      const ids = rows.map((r) => r.id);
      if (ids.length === 0) return void console.log('No demo data found.');
      try {
        await pool.query('BEGIN');
        await pool.query('DELETE FROM listings WHERE seller_id = ANY($1)', [ids]);
        await pool.query('DELETE FROM farms WHERE owner_id = ANY($1)', [ids]);
        await pool.query('DELETE FROM users WHERE id = ANY($1)', [ids]);
        await pool.query('COMMIT');
        console.log(`Removed ${ids.length} demo accounts and their produce.`);
      } catch (err) {
        await pool.query('ROLLBACK');
        throw new Error(
          `Could not remove the demo data, probably because someone made offers or orders on it. Nothing was changed. (${(err as Error).message})`,
        );
      }
      return;
    }

    const existing = await pool.query('SELECT 1 FROM users WHERE phone = ANY($1) LIMIT 1', [phones]);
    if (existing.rowCount) return void console.log('Demo data is already there. Run with --remove first to start again.');

    const chosen = password ?? randomBytes(12).toString('base64url');
    const hash = await argon2.hash(chosen, { type: argon2.argon2id });
    const ids: string[] = [];
    await pool.query('BEGIN');
    for (const [i, f] of FARMERS.entries()) {
      const { rows } = await pool.query(
        `INSERT INTO users (full_name, phone, password_hash, role, county, sub_county) VALUES ($1, $2, $3, 'FARMER', $4, $5) RETURNING id`,
        [f.name, DEMO_PHONES.farmers[i], hash, f.county, f.subCounty],
      );
      ids.push(rows[0].id);
    }
    for (const [i, name] of BUYERS.entries()) {
      await pool.query(`INSERT INTO users (full_name, phone, password_hash, role) VALUES ($1, $2, $3, 'BUYER')`, [
        name,
        DEMO_PHONES.buyers[i],
        hash,
      ]);
    }
    for (const [farmer, crop, grade, qty, price, note] of LISTINGS) {
      const f = FARMERS[farmer];
      await pool.query(
        `INSERT INTO listings (seller_id, crop, grade, quantity_kg, price_per_kg, county, sub_county, description, status, published_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', now())`,
        [ids[farmer], crop, grade, qty, price, f.county, f.subCounty, `${note} (Demo listing: not real produce.)`],
      );
    }
    await pool.query('COMMIT');

    console.log(`Added ${FARMERS.length} demo farmers, ${BUYERS.length} demo buyers and ${LISTINGS.length} listings.\n`);
    console.log('Sign in with any of these phone numbers:');
    for (const p of phones) console.log(`  ${p}`);
    console.log(`Password: ${chosen}${password ? '' : '   (shown once, write it down)'}`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
