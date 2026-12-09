import { BadRequestException } from '@nestjs/common';
import { OffersService } from './offers.service';

describe('OffersService input rules, checked before the database', () => {
  const service = new OffersService({} as any, {} as any, {} as any);
  const dto = { quantityKg: '100', pricePerKg: '50', deliveryMode: 'COLLECT' as const };

  it('refuses an offer for no produce or at no price', async () => {
    await expect(service.create('buyer', 'listing', { ...dto, quantityKg: '0' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create('buyer', 'listing', { ...dto, pricePerKg: '0' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a counteroffer for no produce or at no price', async () => {
    await expect(service.counter('farmer', 'offer', { quantityKg: '0', pricePerKg: '50' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.counter('farmer', 'offer', { quantityKg: '10', pricePerKg: '0' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
