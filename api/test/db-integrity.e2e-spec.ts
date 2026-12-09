import { Pool } from 'pg';
import { runMigrations } from '../src/db/migrate';
import { parseDatabaseSsl, poolConfig } from '../src/db/pool-config';
import { assertTestDatabase } from './helpers';

const url = assertTestDatabase(process.env.DATABASE_URL);
let pool: Pool;

async function insertUser(role: 'FARMER' | 'BUYER', phone: string): Promise<string> {
  const { rows } = await pool.query(`INSERT INTO users (phone, password_hash, full_name, role) VALUES ($1, 'x', $2, $3) RETURNING id`, [
    phone,
    `User ${phone}`,
    role,
  ]);
  return rows[0].id;
}

async function insertAccount(code: string, type: string): Promise<string> {
  const { rows } = await pool.query(
    `INSERT INTO ledger_accounts (code, name, type) VALUES ($1, $1, $2::ledger_account_type) RETURNING id`,
    [code, type],
  );
  return rows[0].id;
}

beforeAll(async () => {
  const ssl = parseDatabaseSsl(process.env.DATABASE_SSL);
  pool = new Pool(poolConfig(url, ssl));
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await runMigrations(url, ssl);
});

afterAll(async () => {
  await pool.end();
});

describe('ledger integrity', () => {
  let cash: string;
  let held: string;

  beforeAll(async () => {
    cash = await insertAccount('TEST_CLEARING', 'ASSET');
    held = await insertAccount('TEST_HELD', 'LIABILITY');
  });

  async function post(reference: string, lines: Array<[string, string, string]>) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `INSERT INTO journal_entries (reference, type, description) VALUES ($1, 'TEST', 'test') RETURNING id`,
        [reference],
      );
      for (const [account, debit, credit] of lines) {
        await client.query(`INSERT INTO journal_lines (entry_id, account_id, debit, credit) VALUES ($1, $2, $3, $4)`, [
          rows[0].id,
          account,
          debit,
          credit,
        ]);
      }
      await client.query('COMMIT');
      return rows[0].id as string;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  it('accepts a balanced entry', async () => {
    const id = await post('bal-1', [
      [cash, '1000.0000', '0'],
      [held, '0', '1000.0000'],
    ]);
    expect(id).toBeDefined();
  });

  it('rejects an unbalanced entry at commit', async () => {
    await expect(
      post('unbal-1', [
        [cash, '1000.0000', '0'],
        [held, '0', '999.9999'],
      ]),
    ).rejects.toThrow(/unbalanced/);
  });

  it('rejects an entry with a single line', async () => {
    await expect(post('single-1', [[cash, '5.0000', '0']])).rejects.toThrow(/fewer than two lines/);
  });

  it('rejects a line that is both debit and credit, or neither', async () => {
    await expect(
      post('both-1', [
        [cash, '5', '5'],
        [held, '0', '1'],
      ]),
    ).rejects.toThrow(/journal_lines_one_sided/);
    await expect(
      post('none-1', [
        [cash, '0', '0'],
        [held, '0', '0'],
      ]),
    ).rejects.toThrow(/journal_lines_one_sided/);
  });

  it('rejects negative amounts', async () => {
    await expect(
      post('neg-1', [
        [cash, '-5', '0'],
        [held, '0', '-5'],
      ]),
    ).rejects.toThrow();
  });

  it('rejects a duplicate reference', async () => {
    await expect(
      post('bal-1', [
        [cash, '1', '0'],
        [held, '0', '1'],
      ]),
    ).rejects.toThrow(/journal_entries_reference_key/);
  });

  it('forbids updating or deleting posted rows', async () => {
    await expect(pool.query(`UPDATE journal_lines SET debit = 1 WHERE debit > 0`)).rejects.toThrow(/append-only/);
    await expect(pool.query(`DELETE FROM journal_entries`)).rejects.toThrow(/append-only/);
    await expect(pool.query(`TRUNCATE journal_lines CASCADE`)).rejects.toThrow(/append-only/);
  });

  it('forbids rewriting the audit log and status history', async () => {
    await pool.query(`INSERT INTO audit_log (action) VALUES ('test')`);
    await expect(pool.query(`UPDATE audit_log SET action = 'edited'`)).rejects.toThrow(/append-only/);
    await expect(pool.query(`DELETE FROM audit_log`)).rejects.toThrow(/append-only/);
  });
});

describe('marketplace integrity', () => {
  let farmer: string;
  let buyer: string;

  beforeAll(async () => {
    farmer = await insertUser('FARMER', '+254700000001');
    buyer = await insertUser('BUYER', '+254700000002');
  });

  const listing = (seller: string, qty: string, reserved = '0', sold = '0') =>
    pool.query(
      `INSERT INTO listings (seller_id, crop, grade, quantity_kg, reserved_kg, sold_kg, price_per_kg, county, sub_county)
       VALUES ($1, 'Irish potato', 'A', $2, $3, $4, 55, 'Nandi', 'Chesumei') RETURNING id`,
      [seller, qty, reserved, sold],
    );

  it('prevents reserving more than is listed', async () => {
    await expect(listing(farmer, '100', '80', '30')).rejects.toThrow(/listings_no_oversell/);
    const ok = await listing(farmer, '100', '60', '40');
    expect(ok.rows[0].id).toBeDefined();
  });

  it('rejects non-positive quantity and price', async () => {
    await expect(listing(farmer, '0')).rejects.toThrow(/listings_quantity_positive/);
    await expect(
      pool.query(
        `INSERT INTO listings (seller_id, crop, grade, quantity_kg, price_per_kg, county, sub_county)
         VALUES ($1, 'Maize', 'A', 10, 0, 'Uasin Gishu', 'Turbo')`,
        [farmer],
      ),
    ).rejects.toThrow(/listings_price_positive/);
  });

  it('rejects a phone number that is not E.164 and a duplicate phone', async () => {
    await expect(insertUser('FARMER', '0712345678')).rejects.toThrow(/users_phone_e164/);
    await expect(insertUser('BUYER', '+254700000001')).rejects.toThrow(/users_phone_key/);
  });

  it('rejects an order whose total does not equal subtotal plus fee, or with identical parties', async () => {
    const l = await listing(farmer, '500');
    const base = [l.rows[0].id, 100, 55, 5500, 'POTATO', 'A', 'Nandi'];
    await expect(
      pool.query(
        `INSERT INTO orders (order_number, listing_id, buyer_id, seller_id, quantity_kg, price_per_kg, subtotal, platform_fee, total, delivery_mode, crop_snapshot, grade_snapshot, county_snapshot)
         VALUES ('AL-T-1', $1, $2, $3, $4, $5, $6, 100, 5000, 'COLLECT', $7, $8, $9)`,
        [base[0], buyer, farmer, base[1], base[2], base[3], base[4], base[5], base[6]],
      ),
    ).rejects.toThrow(/orders_amounts_valid/);
    await expect(
      pool.query(
        `INSERT INTO orders (order_number, listing_id, buyer_id, seller_id, quantity_kg, price_per_kg, subtotal, platform_fee, total, delivery_mode, crop_snapshot, grade_snapshot, county_snapshot)
         VALUES ('AL-T-2', $1, $2, $2, 100, 55, 5500, 110, 5610, 'COLLECT', 'POTATO', 'A', 'Nandi')`,
        [base[0], farmer],
      ),
    ).rejects.toThrow(/orders_parties_differ/);
  });

  it('allows only one open dispute per order', async () => {
    const l = await listing(farmer, '500');
    const order = await pool.query(
      `INSERT INTO orders (order_number, listing_id, buyer_id, seller_id, quantity_kg, price_per_kg, subtotal, platform_fee, total, delivery_mode, crop_snapshot, grade_snapshot, county_snapshot)
       VALUES ('AL-T-3', $1, $2, $3, 100, 55, 5500, 110, 5610, 'COLLECT', 'POTATO', 'A', 'Nandi') RETURNING id`,
      [l.rows[0].id, buyer, farmer],
    );
    const id = order.rows[0].id;
    await pool.query(`INSERT INTO disputes (order_id, raised_by, reason) VALUES ($1, $2, 'short weight')`, [id, buyer]);
    await expect(pool.query(`INSERT INTO disputes (order_id, raised_by, reason) VALUES ($1, $2, 'again')`, [id, buyer])).rejects.toThrow(
      /disputes_one_open_per_order/,
    );
  });
});
