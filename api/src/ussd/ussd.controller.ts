import { Body, Controller, Header, HttpCode, Inject, NotFoundException, Param, Post, Req } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { timingSafeEqual } from 'crypto';
import { Request } from 'express';
import { Public } from '../auth/auth.guard';
import { normaliseKenyanPhone } from '../common/phone';
import { Env, ENV } from '../config/env';
import { UssdService } from './ussd.service';

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

@Controller('webhooks/ussd')
@SkipThrottle() // every request comes from the telecom gateway's addresses, so a per-address limit would block real farmers
export class UssdController {
  constructor(
    private readonly ussd: UssdService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Africa's Talking posts form fields: sessionId, serviceCode, phoneNumber, text. The secret in the path keeps strangers out. */
  @Public()
  @HttpCode(200)
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @Post(':secret')
  async handle(@Param('secret') secret: string, @Body() body: Record<string, string>, @Req() req: Request): Promise<string> {
    const expected = this.env.ussdSecret;
    if (!expected || !safeEqual(secret, expected)) throw new NotFoundException();
    if (this.env.ussdAllowedIps.length > 0 && !this.env.ussdAllowedIps.includes(req.ip ?? '')) throw new NotFoundException();

    const phone = normaliseKenyanPhone(String(body?.phoneNumber ?? ''));
    if (!phone) return 'END Sorry, we could not read your phone number.';
    try {
      return await this.ussd.handle(phone, String(body?.text ?? ''));
    } catch {
      return 'END Sorry, something went wrong. Please try again in a moment.';
    }
  }
}
