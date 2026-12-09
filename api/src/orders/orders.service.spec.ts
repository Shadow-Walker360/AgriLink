import { BadRequestException } from '@nestjs/common';
import { OrdersService } from './orders.service';

describe('OrdersService input rules, checked before the database', () => {
  const service = new OrdersService({} as any, {} as any, {} as any);

  it('refuses to record a delivery of nothing', async () => {
    await expect(service.markDelivered('seller', 'order', '0')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.markDelivered('seller', 'order', '0.000')).rejects.toBeInstanceOf(BadRequestException);
  });
});
