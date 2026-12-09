import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { CurrentUser, Roles } from '../auth/auth.guard';
import { AuthUser } from '../auth/auth.types';
import { DisputesService } from '../disputes/disputes.service';
import { PaymentsService } from '../payments/payments.service';
import { RefundsService } from '../refunds/refunds.service';
import { SettlementsService } from '../settlements/settlements.service';
import { AdminService } from './admin.service';

class PayoutDto {
  @IsString() @Matches(/^[A-Z0-9]{8,14}$/, { message: 'Enter the M-Pesa receipt number, for example SLF3Z8K1QX' }) payoutReference: string;
}
class ResolveDisputeDto {
  @IsIn(['REFUND_BUYER', 'PAY_SELLER']) outcome: 'REFUND_BUYER' | 'PAY_SELLER';
  @IsOptional() @Matches(/^\d{1,11}(\.\d{1,3})?$/) acceptedKg?: string;
  @IsString() @Length(5, 1000) note: string;
}
class ReviewPaymentDto {
  @IsIn(['CONFIRM', 'REJECT']) action: 'CONFIRM' | 'REJECT';
  @IsOptional() @Matches(/^[A-Z0-9]{8,14}$/) receipt?: string;
  @IsString() @Length(5, 500) note: string;
}
class UserChangeDto {
  @IsOptional() @IsIn(['VERIFIED', 'REJECTED']) verification?: 'VERIFIED' | 'REJECTED';
  @IsOptional() @IsIn(['ACTIVE', 'SUSPENDED']) status?: 'ACTIVE' | 'SUSPENDED';
}
class UserQueryDto {
  @IsOptional() @IsIn(['FARMER', 'BUYER', 'ADMIN']) role?: 'FARMER' | 'BUYER' | 'ADMIN';
  @IsOptional() @IsString() @MaxLength(60) search?: string;
}

@Controller('admin')
@Roles('ADMIN')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly payments: PaymentsService,
    private readonly settlements: SettlementsService,
    private readonly refunds: RefundsService,
    private readonly disputes: DisputesService,
  ) {}

  @Get('overview') overview() {
    return this.admin.overview();
  }
  @Get('ledger/trial-balance') trialBalance() {
    return this.admin.trialBalance();
  }

  @Get('users') users(@Query() q: UserQueryDto) {
    return this.admin.listUsers(q);
  }
  @HttpCode(200) @Post('users/:id') updateUser(
    @CurrentUser() a: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UserChangeDto,
  ) {
    return this.admin.setUserState(a.id, id, dto);
  }

  @Get('payments/review') paymentsForReview() {
    return this.payments.listForReview();
  }
  @HttpCode(200) @Post('payments/:id/review') reviewPayment(
    @CurrentUser() a: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewPaymentDto,
  ) {
    return this.payments.resolveReview(a.id, id, dto.action, dto.receipt, dto.note);
  }

  @Get('settlements') settlementList(@Query('status') status?: 'PENDING_APPROVAL' | 'COMPLETED') {
    return this.settlements.list(status);
  }
  @HttpCode(200) @Post('settlements/:id/pay') paySettlement(
    @CurrentUser() a: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PayoutDto,
  ) {
    return this.admin.approveSettlement(a.id, id, dto.payoutReference);
  }

  @Get('refunds') refundList(@Query('status') status?: 'PENDING' | 'COMPLETED') {
    return this.refunds.list(status);
  }
  @HttpCode(200) @Post('refunds/:id/pay') payRefund(
    @CurrentUser() a: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PayoutDto,
  ) {
    return this.refunds.complete(a.id, id, dto.payoutReference);
  }

  @Get('disputes') disputeList(@Query('status') status?: 'OPEN' | 'RESOLVED') {
    return this.disputes.list(status);
  }
  @HttpCode(200) @Post('disputes/:id/resolve') resolveDispute(
    @CurrentUser() a: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDisputeDto,
  ) {
    return this.disputes.resolve(a.id, id, dto);
  }
}
