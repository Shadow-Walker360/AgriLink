import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.guard';
import { AuthUser } from '../auth/auth.types';
import { AcceptDeliveryDto, CancelOrderDto, DeliveredDto } from './orders.dto';
import { OrdersService } from './orders.service';

@Controller('orders')
@Roles('FARMER', 'BUYER')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.orders.listMine(user.id, user.role);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.getForParty(user.id, id);
  }

  @Roles('BUYER')
  @HttpCode(200)
  @Post(':id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelOrderDto) {
    return this.orders.cancelUnpaid(user.id, id, dto.reason);
  }

  @Roles('FARMER')
  @HttpCode(200)
  @Post(':id/dispatch')
  dispatch(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.dispatch(user.id, id);
  }

  @Roles('FARMER')
  @HttpCode(200)
  @Post(':id/delivered')
  delivered(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DeliveredDto) {
    return this.orders.markDelivered(user.id, id, dto.deliveredKg);
  }

  @Roles('BUYER')
  @HttpCode(200)
  @Post(':id/accept')
  accept(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AcceptDeliveryDto) {
    return this.orders.acceptDelivery(user.id, id, dto.acceptedKg);
  }
}
