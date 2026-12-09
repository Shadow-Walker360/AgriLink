import { Inject, Injectable, Logger } from '@nestjs/common';
import { Env, ENV, MpesaConfig } from '../config/env';

export class MpesaError extends Error {
  constructor(
    message: string,
    /** True when we cannot tell whether Safaricom acted on the request (timeout, dropped connection). */
    readonly outcomeUnknown: boolean,
    readonly code?: string,
  ) {
    super(message);
  }
}

export interface StkPushInput {
  amount: string;
  phone: string;
  accountReference: string;
  description: string;
}
export interface StkPushResult {
  merchantRequestId: string;
  checkoutRequestId: string;
}
export type StkQueryResult =
  | { status: 'SUCCESS'; resultCode: string; resultDesc: string }
  | { status: 'FAILED'; resultCode: string; resultDesc: string }
  | { status: 'PROCESSING'; resultCode: string; resultDesc: string };

const REQUEST_TIMEOUT_MS = 20_000;

/** Daraja timestamps are East Africa Time, formatted YYYYMMDDHHmmss. */
export function darajaTimestamp(now = new Date()): string {
  const eat = new Date(now.getTime() + 3 * 3_600_000);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${eat.getUTCFullYear()}${p(eat.getUTCMonth() + 1)}${p(eat.getUTCDate())}${p(eat.getUTCHours())}${p(eat.getUTCMinutes())}${p(eat.getUTCSeconds())}`;
}

@Injectable()
export class MpesaClient {
  private readonly logger = new Logger('Mpesa');
  private token: { value: string; expiresAt: number } | null = null;
  private readonly config: MpesaConfig | null;

  constructor(@Inject(ENV) env: Env) {
    this.config = env.mpesa;
  }

  get enabled(): boolean {
    return this.config !== null;
  }

  get callbackSecret(): string | null {
    return this.config?.callbackSecret ?? null;
  }

  get allowedCallbackIps(): string[] {
    return this.config?.allowedCallbackIps ?? [];
  }

  async stkPush(input: StkPushInput): Promise<StkPushResult> {
    const c = this.need();
    const timestamp = darajaTimestamp();
    const body = {
      BusinessShortCode: c.shortcode,
      Password: Buffer.from(`${c.shortcode}${c.passkey}${timestamp}`).toString('base64'),
      Timestamp: timestamp,
      TransactionType: c.transactionType,
      Amount: Number(input.amount),
      PartyA: input.phone.replace(/^\+/, ''),
      PartyB: c.till,
      PhoneNumber: input.phone.replace(/^\+/, ''),
      CallBackURL: c.callbackUrl,
      AccountReference: input.accountReference.slice(0, 12),
      TransactionDesc: input.description.slice(0, 13),
    };
    const res = await this.call('/mpesa/stkpush/v1/processrequest', body);
    if (String(res.ResponseCode) !== '0' || !res.CheckoutRequestID) {
      throw new MpesaError(
        String(res.ResponseDescription ?? res.errorMessage ?? 'Safaricom rejected the request'),
        false,
        String(res.ResponseCode ?? res.errorCode ?? ''),
      );
    }
    return { merchantRequestId: String(res.MerchantRequestID), checkoutRequestId: String(res.CheckoutRequestID) };
  }

  /** Asks Safaricom for the outcome of a request. Used to double-check callbacks and to resolve payments whose callback never arrived. */
  async stkQuery(checkoutRequestId: string): Promise<StkQueryResult> {
    const c = this.need();
    const timestamp = darajaTimestamp();
    let res: Record<string, any>;
    try {
      res = await this.call('/mpesa/stkpushquery/v1/query', {
        BusinessShortCode: c.shortcode,
        Password: Buffer.from(`${c.shortcode}${c.passkey}${timestamp}`).toString('base64'),
        Timestamp: timestamp,
        CheckoutRequestID: checkoutRequestId,
      });
    } catch (err) {
      // Daraja answers "still being processed" with an error body rather than a result code.
      if (err instanceof MpesaError && err.code === '500.001.1001')
        return { status: 'PROCESSING', resultCode: err.code, resultDesc: err.message };
      throw err;
    }
    const resultCode = String(res.ResultCode ?? '');
    const resultDesc = String(res.ResultDesc ?? '');
    if (resultCode === '0') return { status: 'SUCCESS', resultCode, resultDesc };
    if (resultCode === '') return { status: 'PROCESSING', resultCode, resultDesc };
    return { status: 'FAILED', resultCode, resultDesc };
  }

  private need(): MpesaConfig {
    if (!this.config) throw new MpesaError('M-Pesa is not configured', false);
    return this.config;
  }

  private async accessToken(): Promise<string> {
    const c = this.need();
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const auth = Buffer.from(`${c.consumerKey}:${c.consumerSecret}`).toString('base64');
    let res: Response;
    try {
      res = await fetch(`${c.baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      // No request has reached the payment stage yet, so this is a clean failure, not an unknown outcome.
      throw new MpesaError('Could not reach Safaricom to sign in', false);
    }
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json.access_token) {
      this.logger.error(`Daraja token request failed with status ${res.status}`);
      throw new MpesaError('Safaricom sign-in failed', false);
    }
    this.token = { value: json.access_token, expiresAt: Date.now() + Number(json.expires_in ?? 3599) * 1000 };
    return this.token.value;
  }

  private async call(path: string, body: unknown): Promise<Record<string, any>> {
    const c = this.need();
    const token = await this.accessToken();
    let res: Response;
    try {
      res = await fetch(`${c.baseUrl}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new MpesaError('No response from Safaricom', true);
    }
    const json: any = await res.json().catch(() => null);
    if (res.status === 401) this.token = null;
    if (!json) throw new MpesaError(`Unreadable response from Safaricom (status ${res.status})`, res.status >= 500);
    if (!res.ok)
      throw new MpesaError(
        String(json.errorMessage ?? json.ResponseDescription ?? 'Safaricom error'),
        res.status >= 500,
        String(json.errorCode ?? ''),
      );
    return json;
  }
}
