import { BadRequestException } from '@nestjs/common';
import { availableKg, ListingsService } from './listings.service';

describe('availableKg', () => {
  it('is what is left after stock is held for orders and sold', () => {
    expect(availableKg({ quantityKg: '2000.000', reservedKg: '400.000', soldKg: '350.000' })).toBe('1250.000');
    expect(availableKg({ quantityKg: '100.000', reservedKg: '0.000', soldKg: '100.000' })).toBe('0.000');
  });

  it('does not suffer rounding error with fractions of a kilo', () => {
    expect(availableKg({ quantityKg: '0.300', reservedKg: '0.100', soldKg: '0.100' })).toBe('0.100');
  });
});

describe('ListingsService.create: input rules checked before the database', () => {
  const service = new ListingsService({} as any, {} as any);
  const dto = { crop: 'Maize', grade: 'A', quantityKg: '100', pricePerKg: '50', county: 'Nandi', subCounty: 'Aldai' };

  it('refuses a quantity of zero', async () => {
    await expect(service.create('seller', { ...dto, quantityKg: '0' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create('seller', { ...dto, quantityKg: '0.000' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a price of zero', async () => {
    await expect(service.create('seller', { ...dto, pricePerKg: '0' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
