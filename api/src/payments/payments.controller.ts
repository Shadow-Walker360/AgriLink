import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, Roles } from '../auth/auth.guard';
import { AuthUser } from '../auth/auth.types';
import { PaymentsService } from './payments.service';

class PayDto {
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
}

@Controller()
@Roles('BUYER')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** Sends an M-Pesa prompt to the buyer's phone. */
  @HttpCode(200)
  @Post('orders/:id/pay')
  pay(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() dto: PayDto,
  ) {
    return this.payments.initiate(user.id, id, key, dto.phone);
  }

  @Get('payments/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.getForBuyer(user.id, id);
  }
}
