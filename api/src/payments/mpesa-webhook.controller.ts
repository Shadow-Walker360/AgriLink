import { Body, Controller, HttpCode, Logger, NotFoundException, Param, Post, Req } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { timingSafeEqual } from 'crypto';
import { Request } from 'express';
import { Public } from '../auth/auth.guard';
import { MpesaClient } from '../mpesa/mpesa.client';
import { PaymentsService } from './payments.service';

const ACK = { ResultCode: 0, ResultDesc: 'Accepted' };

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

interface StkCallbackBody {
  Body?: {
    stkCallback?: {
      MerchantRequestID?: string;
      CheckoutRequestID?: string;
      ResultCode?: number | string;
      ResultDesc?: string;
      CallbackMetadata?: { Item?: Array<{ Name: string; Value?: string | number }> };
    };
  };
}

@Controller('webhooks/mpesa')
@SkipThrottle()
export class MpesaWebhookController {
  private readonly logger = new Logger('MpesaWebhook');

  constructor(
    private readonly mpesa: MpesaClient,
    private readonly payments: PaymentsService,
  ) {}

  /**
   * Safaricom does not sign callbacks, so the URL carries a secret and, when configured, the sender's IP is checked.
   * A "success" is never trusted on its own: it is confirmed with a query to Safaricom before money is recorded.
   */
  @Public()
  @HttpCode(200)
  @Post(':secret')
  async callback(@Param('secret') secret: string, @Body() body: StkCallbackBody, @Req() req: Request) {
    const expected = this.mpesa.callbackSecret;
    if (!expected || !safeEqual(secret, expected)) throw new NotFoundException();
    const allowed = this.mpesa.allowedCallbackIps;
    if (allowed.length > 0 && !allowed.includes(req.ip ?? '')) {
      this.logger.warn(`Callback from an address that is not allowed: ${req.ip}`);
      throw new NotFoundException();
    }

    const cb = body?.Body?.stkCallback;
    if (!cb?.CheckoutRequestID || cb.ResultCode === undefined) {
      this.logger.warn('Callback with an unexpected shape was ignored');
      return ACK;
    }
    const resultCode = String(cb.ResultCode);
    const first = await this.payments.recordEvent(`${cb.CheckoutRequestID}:${resultCode}`, body, 'RECEIVED');
    if (!first) return ACK; // Safaricom retries; the second copy changes nothing.

    try {
      const items = new Map((cb.CallbackMetadata?.Item ?? []).map((i) => [i.Name, i.Value]));
      if (resultCode === '0') {
        const check = await this.mpesa.stkQuery(cb.CheckoutRequestID).catch(() => null);
        if (!check || check.status === 'PROCESSING') return ACK; // the re-check job will settle it
        if (check.status === 'FAILED') {
          this.logger.error(`Callback said success but Safaricom's query says failed for ${cb.CheckoutRequestID}`);
          return ACK;
        }
      }
      const outcome = await this.payments.applyResult({
        checkoutRequestId: cb.CheckoutRequestID,
        resultCode,
        resultDesc: cb.ResultDesc ?? '',
        amount: items.has('Amount') ? String(items.get('Amount')) : undefined,
        receipt: items.has('MpesaReceiptNumber') ? String(items.get('MpesaReceiptNumber')) : undefined,
      });
      if (outcome === 'unmatched')
        this.logger.error(
          `Callback for ${cb.CheckoutRequestID} matches no payment. Money may have been received. Check the provider events`,
        );
    } catch (err) {
      // Never tell Safaricom to retry forever; the re-check job and the stored event cover recovery.
      this.logger.error(`Callback handling failed for ${cb.CheckoutRequestID}`, err instanceof Error ? err.stack : String(err));
    }
    return ACK;
  }
}
