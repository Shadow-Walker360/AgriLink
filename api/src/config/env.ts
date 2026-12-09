import { DatabaseSsl, parseDatabaseSsl } from '../db/pool-config';

export type NodeEnvName = 'development' | 'test' | 'staging' | 'production';
export type MpesaTransactionType = 'CustomerBuyGoodsOnline' | 'CustomerPayBillOnline';

export interface MpesaConfig {
  baseUrl: string;
  consumerKey: string;
  consumerSecret: string;
  /** Store (head office) number the Buy Goods till belongs to. Used for the request and the password. */
  shortcode: string;
  /** The till number that receives the money (PartyB). For a Paybill test, the same as the shortcode. */
  till: string;
  /** Buy Goods for a till, or Paybill for Safaricom's sandbox test shortcode. */
  transactionType: MpesaTransactionType;
  passkey: string;
  callbackUrl: string;
  callbackSecret: string;
  allowedCallbackIps: string[];
}

export interface Env {
  nodeEnv: NodeEnvName;
  /** True for production and staging: the settings that protect a live site cannot be relaxed. */
  strict: boolean;
  /** Only production asks search engines to index the site. */
  indexable: boolean;
  databaseSsl: DatabaseSsl;
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  accessTtlSeconds: number;
  refreshTtlDays: number;
  corsOrigins: string[];
  trustProxy: boolean;
  rateLimitDisabled: boolean;
  jobsEnabled: boolean;
  orderPaymentWindowMinutes: number;
  mpesa: MpesaConfig | null;
  ussdSecret: string | null;
  ussdAllowedIps: string[];
  /** Public address of the site, with no trailing slash. Used in robots.txt, sitemaps and share previews. */
  siteUrl: string;
}

export const ENV = Symbol('ENV');

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const nodeEnv = (source.NODE_ENV ?? 'development') as NodeEnvName;
  const strict = nodeEnv === 'production' || nodeEnv === 'staging';
  const databaseUrl = source.DATABASE_URL;
  const jwtSecret = source.JWT_SECRET;
  const problems: string[] = [];

  if (!['development', 'test', 'staging', 'production'].includes(nodeEnv))
    problems.push('NODE_ENV must be development, staging or production');
  if (!databaseUrl) problems.push('DATABASE_URL is required');
  let databaseSsl: DatabaseSsl = 'disable';
  try {
    databaseSsl = parseDatabaseSsl(source.DATABASE_SSL);
  } catch (err) {
    problems.push((err as Error).message);
  }
  if (!jwtSecret) problems.push('JWT_SECRET is required');
  else if (jwtSecret.length < 32) problems.push('JWT_SECRET must be at least 32 characters');
  const mpesaKeys = [
    'MPESA_CONSUMER_KEY',
    'MPESA_CONSUMER_SECRET',
    'MPESA_SHORTCODE',
    'MPESA_TILL',
    'MPESA_PASSKEY',
    'MPESA_CALLBACK_BASE_URL',
    'MPESA_CALLBACK_SECRET',
  ];
  const mpesaMissing = mpesaKeys.filter((k) => !source[k]);
  if (nodeEnv === 'production' && mpesaMissing.length > 0) problems.push(`M-Pesa is not configured: ${mpesaMissing.join(', ')}`);
  if (source.MPESA_CALLBACK_SECRET && source.MPESA_CALLBACK_SECRET.length < 24)
    problems.push('MPESA_CALLBACK_SECRET must be at least 24 characters');
  if (nodeEnv === 'production' && source.MPESA_ENV !== 'production') problems.push('MPESA_ENV must be "production" in production');
  const siteUrl = (source.SITE_URL ?? 'https://agrilink.co.ke').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+$/.test(siteUrl)) problems.push('SITE_URL must look like https://yourdomain.co.ke, with no path');
  if (strict && (!source.SITE_URL || !siteUrl.startsWith('https://')))
    problems.push(`SITE_URL is required in ${nodeEnv} and must start with https://`);
  const mpesaType = source.MPESA_TRANSACTION_TYPE ?? 'CustomerBuyGoodsOnline';
  if (mpesaType !== 'CustomerBuyGoodsOnline' && mpesaType !== 'CustomerPayBillOnline')
    problems.push('MPESA_TRANSACTION_TYPE must be CustomerBuyGoodsOnline or CustomerPayBillOnline');
  if (nodeEnv === 'production' && mpesaType !== 'CustomerBuyGoodsOnline')
    problems.push('MPESA_TRANSACTION_TYPE must be CustomerBuyGoodsOnline in production (your till is a Buy Goods till)');
  if (source.USSD_SECRET && source.USSD_SECRET.length < 24) problems.push('USSD_SECRET must be at least 24 characters');
  if (problems.length > 0) {
    throw new Error(`Invalid environment: ${problems.join('; ')}`);
  }

  return {
    nodeEnv,
    strict,
    indexable: nodeEnv === 'production',
    databaseSsl,
    port: Number(source.PORT ?? 3000),
    databaseUrl: databaseUrl as string,
    jwtSecret: jwtSecret as string,
    accessTtlSeconds: Number(source.ACCESS_TTL_SECONDS ?? 900),
    refreshTtlDays: Number(source.REFRESH_TTL_DAYS ?? 30),
    corsOrigins: (source.CORS_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    trustProxy: source.TRUST_PROXY === 'true',
    // Honoured in development and tests only, so a stray variable can never switch protection off in a deployed site.
    jobsEnabled: nodeEnv !== 'test' && source.JOBS_ENABLED !== 'false',
    orderPaymentWindowMinutes: Number(source.ORDER_PAYMENT_WINDOW_MINUTES ?? 30),
    mpesa: mpesaMissing.length > 0 ? null : buildMpesa(source, strict, mpesaType as MpesaTransactionType),
    siteUrl,
    ussdSecret: source.USSD_SECRET || null,
    ussdAllowedIps: (source.USSD_ALLOWED_IPS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    rateLimitDisabled: !strict && source.RATE_LIMIT_DISABLED === 'true',
  };
}

function buildMpesa(source: NodeJS.ProcessEnv, strict: boolean, transactionType: MpesaTransactionType): MpesaConfig {
  const live = source.MPESA_ENV === 'production';
  // The base URL can be overridden only in development and tests, so a live or staging site always talks to Safaricom.
  const override = !strict ? source.MPESA_BASE_URL : undefined;
  return {
    baseUrl: override ?? (live ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke'),
    consumerKey: source.MPESA_CONSUMER_KEY as string,
    consumerSecret: source.MPESA_CONSUMER_SECRET as string,
    shortcode: source.MPESA_SHORTCODE as string,
    till: source.MPESA_TILL as string,
    transactionType,
    passkey: source.MPESA_PASSKEY as string,
    callbackUrl: `${(source.MPESA_CALLBACK_BASE_URL as string).replace(/\/+$/, '')}/api/v1/webhooks/mpesa/${source.MPESA_CALLBACK_SECRET}`,
    callbackSecret: source.MPESA_CALLBACK_SECRET as string,
    allowedCallbackIps: (source.MPESA_CALLBACK_IPS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
}
