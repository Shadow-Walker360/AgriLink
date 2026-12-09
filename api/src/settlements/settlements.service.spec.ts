import { ConflictException } from '@nestjs/common';
import { ACCOUNTS, sellerPayable } from '../ledger/ledger.service';
import { SettlementsService } from './settlements.service';

const order = (over: Record<string, unknown> = {}) =>
  ({
    id: 'order-1',
    orderNumber: 'AL-2026-000001',
    buyerId: 'buyer-1',
    sellerId: 'farmer-1',
    pricePerKg: '50.0000',
    total: '20400.0000',
    ...over,
  }) as any;

function setup() {
  let saved: any;
  const tx: any = {
    insert: jest.fn(() => ({
      values: (v: unknown) => {
        saved = v;
        return { returning: async () => [{ id: 'settlement-1', ...(v as object) }] };
      },
    })),
  };
  const ledger = { post: jest.fn().mockResolvedValue(true) };
  const refunds = { createRow: jest.fn() };
  const audit = { record: jest.fn() };
  const service = new SettlementsService({} as any, ledger as any, refunds as any, audit as any);
  return { service, tx, ledger, refunds, audit, saved: () => saved };
}

const linesOf = (ledger: { post: jest.Mock }) =>
  ledger.post.mock.calls[0][1].lines as Array<{ account: { code: string }; debit?: string; credit?: string }>;

describe('SettlementsService.createFor', () => {
  it('pays the farmer the full goods value and keeps the fee when everything is accepted', async () => {
    const { service, tx, ledger, refunds, saved } = setup();
    await service.createFor(tx, order(), '400.000');

    expect(saved()).toMatchObject({
      orderId: 'order-1',
      sellerId: 'farmer-1',
      grossAmount: '20400.0000',
      feeAmount: '400.0000',
      netAmount: '20000.0000',
    });
    expect(linesOf(ledger)).toEqual([
      { account: ACCOUNTS.ORDER_FUNDS_HELD, debit: '20400.0000' },
      { account: sellerPayable('farmer-1'), credit: '20000.0000' },
      { account: ACCOUNTS.COMMISSION_REVENUE, credit: '400.0000' },
    ]);
    expect(refunds.createRow).not.toHaveBeenCalled();
  });

  it('refunds the buyer for the part that was not accepted', async () => {
    const { service, tx, ledger, refunds, saved } = setup();
    await service.createFor(tx, order(), '350.000');

    expect(saved()).toMatchObject({ netAmount: '17500.0000', feeAmount: '350.0000', grossAmount: '17850.0000' });
    expect(linesOf(ledger).find((l) => l.account.code === 'BUYER_REFUNDS_PAYABLE')?.credit).toBe('2550.0000');
    expect(refunds.createRow).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ orderId: 'order-1', buyerId: 'buyer-1', amount: '2550.0000' }),
    );
  });

  it('always posts an entry that balances, whatever the quantity', async () => {
    for (const accepted of ['400', '399.5', '250', '33.333', '1', '0.001']) {
      const { service, tx, ledger } = setup();
      await service.createFor(tx, order(), accepted);
      const lines = linesOf(ledger);
      const debit = lines.reduce((s, l) => s + Number(l.debit ?? 0), 0);
      const credit = lines.reduce((s, l) => s + Number(l.credit ?? 0), 0);
      expect(credit).toBeCloseTo(debit, 4);
    }
  });

  it('rounds the goods value to whole shillings, as M-Pesa does', async () => {
    const { service, tx, saved } = setup();
    // 33.333 kg at KES 45 is 1,499.985, which rounds to 1,500. The fee is 2% of that: 30.
    await service.createFor(tx, order({ pricePerKg: '45.0000', total: '1836.0000' }), '33.333');
    expect(saved()).toMatchObject({ netAmount: '1500.0000', feeAmount: '30.0000', grossAmount: '1530.0000' });
  });

  it('leaves out the fee line when the fee rounds to nothing', async () => {
    const { service, tx, ledger } = setup();
    await service.createFor(tx, order({ pricePerKg: '1.0000', total: '10.0000' }), '10');
    expect(linesOf(ledger).map((l) => l.account.code)).toEqual(['ORDER_FUNDS_HELD', 'SELLER_PAYABLE:farmer-1']);
  });

  it('refuses to accept more than the order was worth', async () => {
    const { service, tx, ledger } = setup();
    await expect(service.createFor(tx, order(), '500')).rejects.toBeInstanceOf(ConflictException);
    expect(ledger.post).not.toHaveBeenCalled();
  });
});
