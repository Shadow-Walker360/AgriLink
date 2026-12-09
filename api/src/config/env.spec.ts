import { loadEnv } from './env';
import { parseDatabaseSsl, poolConfig } from '../db/pool-config';

const base = { DATABASE_URL: 'postgresql://u:p@host/db', JWT_SECRET: 'j'.repeat(40) } as Record<string, string>;
const mpesa = {
  MPESA_ENV: 'production',
  MPESA_CONSUMER_KEY: 'k',
  MPESA_CONSUMER_SECRET: 's',
  MPESA_SHORTCODE: '1',
  MPESA_TILL: '2',
  MPESA_PASSKEY: 'p',
  MPESA_CALLBACK_BASE_URL: 'https://x.test',
  MPESA_CALLBACK_SECRET: 'c'.repeat(30),
};
const env = (extra: Record<string, string>) => loadEnv({ ...base, ...extra } as NodeJS.ProcessEnv);

describe('environment names', () => {
  it('accepts development, staging and production, and rejects anything else', () => {
    expect(env({ NODE_ENV: 'development' }).nodeEnv).toBe('development');
    expect(env({ NODE_ENV: 'staging', SITE_URL: 'https://stage.test' }).nodeEnv).toBe('staging');
    expect(() => env({ NODE_ENV: 'prod' })).toThrow(/NODE_ENV/);
  });

  it('treats staging and production as strict, and only production as indexable', () => {
    const dev = env({ NODE_ENV: 'development' });
    const staging = env({ NODE_ENV: 'staging', SITE_URL: 'https://stage.test' });
    const prod = env({ NODE_ENV: 'production', SITE_URL: 'https://shamba.co.ke', ...mpesa });
    expect([dev.strict, staging.strict, prod.strict]).toEqual([false, true, true]);
    expect([dev.indexable, staging.indexable, prod.indexable]).toEqual([false, false, true]);
  });
});

describe('staging', () => {
  it('can run with Safaricom sandbox settings, or with no M-Pesa at all', () => {
    expect(env({ NODE_ENV: 'staging', SITE_URL: 'https://stage.test', ...mpesa, MPESA_ENV: 'sandbox' }).mpesa?.baseUrl).toBe(
      'https://sandbox.safaricom.co.ke',
    );
    expect(env({ NODE_ENV: 'staging', SITE_URL: 'https://stage.test' }).mpesa).toBeNull();
  });

  it('requires an https SITE_URL, like production', () => {
    expect(() => env({ NODE_ENV: 'staging' })).toThrow(/SITE_URL is required in staging/);
    expect(() => env({ NODE_ENV: 'staging', SITE_URL: 'http://stage.test' })).toThrow(/https/);
  });

  it('cannot be pointed at a fake Safaricom or have rate limiting switched off', () => {
    const e = env({
      NODE_ENV: 'staging',
      SITE_URL: 'https://stage.test',
      ...mpesa,
      MPESA_ENV: 'sandbox',
      MPESA_BASE_URL: 'http://evil.test',
      RATE_LIMIT_DISABLED: 'true',
    });
    expect(e.mpesa?.baseUrl).toBe('https://sandbox.safaricom.co.ke');
    expect(e.rateLimitDisabled).toBe(false);
  });
});

describe('production', () => {
  const prod = { NODE_ENV: 'production', SITE_URL: 'https://shamba.co.ke', ...mpesa };

  it('needs live M-Pesa settings, and the live environment', () => {
    expect(env(prod).mpesa?.baseUrl).toBe('https://api.safaricom.co.ke');
    expect(() => env({ ...prod, MPESA_ENV: 'sandbox' })).toThrow(/MPESA_ENV/);
    expect(() => env({ NODE_ENV: 'production', SITE_URL: 'https://shamba.co.ke' })).toThrow(/M-Pesa is not configured/);
  });

  it('must use Buy Goods, because the till is a Buy Goods till', () => {
    expect(env(prod).mpesa?.transactionType).toBe('CustomerBuyGoodsOnline');
    expect(() => env({ ...prod, MPESA_TRANSACTION_TYPE: 'CustomerPayBillOnline' })).toThrow(/Buy Goods/);
  });
});

describe('M-Pesa transaction type', () => {
  it('defaults to Buy Goods, allows Paybill outside production for sandbox testing, and rejects anything else', () => {
    const staging = { NODE_ENV: 'staging', SITE_URL: 'https://stage.test', ...mpesa, MPESA_ENV: 'sandbox' };
    expect(env(staging).mpesa?.transactionType).toBe('CustomerBuyGoodsOnline');
    expect(env({ ...staging, MPESA_TRANSACTION_TYPE: 'CustomerPayBillOnline' }).mpesa?.transactionType).toBe('CustomerPayBillOnline');
    expect(() => env({ ...staging, MPESA_TRANSACTION_TYPE: 'Anything' })).toThrow(/MPESA_TRANSACTION_TYPE/);
  });
});

describe('database connection security', () => {
  it('parses the three modes and rejects the rest', () => {
    expect(parseDatabaseSsl(undefined)).toBe('disable');
    expect(parseDatabaseSsl('Require')).toBe('require');
    expect(parseDatabaseSsl('verify')).toBe('verify');
    expect(() => parseDatabaseSsl('yes')).toThrow(/DATABASE_SSL/);
    expect(() => env({ DATABASE_SSL: 'maybe' })).toThrow(/DATABASE_SSL/);
    expect(env({ DATABASE_SSL: 'require' }).databaseSsl).toBe('require');
  });

  it('turns them into connection settings', () => {
    expect(poolConfig('postgresql://x/y', 'disable').ssl).toBeUndefined();
    expect(poolConfig('postgresql://x/y', 'require').ssl).toEqual({ rejectUnauthorized: false });
    expect(poolConfig('postgresql://x/y', 'verify').ssl).toEqual({ rejectUnauthorized: true });
  });
});
