import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.guard';
import { AuthUser } from '../auth/auth.types';
import { CounterOfferDto, CreateOfferDto } from './offers.dto';
import { OffersService } from './offers.service';

@Controller()
export class OffersController {
  constructor(private readonly offers: OffersService) {}

  @Roles('BUYER')
  @Post('listings/:listingId/offers')
  create(@CurrentUser() user: AuthUser, @Param('listingId', ParseUUIDPipe) listingId: string, @Body() dto: CreateOfferDto) {
    return this.offers.create(user.id, listingId, dto);
  }

  @Roles('FARMER', 'BUYER')
  @Get('offers')
  list(@CurrentUser() user: AuthUser, @Query('listingId') listingId?: string) {
    return this.offers.listMine(user.id, user.role, listingId);
  }

  @Roles('FARMER', 'BUYER')
  @Get('offers/:id/thread')
  thread(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.offers.thread(user.id, id);
  }

  @Roles('FARMER', 'BUYER')
  @HttpCode(200)
  @Post('offers/:id/accept')
  accept(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.offers.accept(user.id, id);
  }

  @Roles('FARMER', 'BUYER')
  @HttpCode(200)
  @Post('offers/:id/reject')
  reject(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.offers.reject(user.id, id);
  }

  @Roles('FARMER', 'BUYER')
  @Post('offers/:id/counter')
  counter(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CounterOfferDto) {
    return this.offers.counter(user.id, id, dto);
  }

  @Roles('FARMER', 'BUYER')
  @HttpCode(200)
  @Post('offers/:id/withdraw')
  withdraw(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.offers.withdraw(user.id, id);
  }
}
