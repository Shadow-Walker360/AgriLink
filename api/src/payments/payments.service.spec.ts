import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { PaymentsService } from './payments.service';

/** A stand-in for the database that answers every select with the rows it is given. */
const dbReturning = (rows: unknown[]) =>
  ({
    select: () => ({ from: () => ({ where: () => ({ limit: async () => rows }) }) }),
  }) as any;

function build(opts: { enabled?: boolean; existing?: unknown[] } = {}) {
  const mpesa = { enabled: opts.enabled ?? true, stkPush: jest.fn() };
  const service = new PaymentsService(dbReturning(opts.existing ?? []), mpesa as any, {} as any, {} as any, {} as any, {} as any);
  return { service, mpesa };
}

const payment = (over: Record<string, unknown> = {}) => ({
  id: 'pay-1',
  orderId: 'order-1',
  status: 'PENDING',
  amount: '20400.0000',
  currency: 'KES',
  payerPhone: '+254712345678',
  providerReference: null,
  failureReason: null,
  createdAt: new Date(),
  confirmedAt: null,
  ...over,
});

describe('PaymentsService.initiate: checks made before any money moves', () => {
  it('refuses to take payment when M-Pesa is not configured, instead of pretending', async () => {
    const { service, mpesa } = build({ enabled: false });
    await expect(service.initiate('buyer-1', 'order-1', 'key-12345678')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(mpesa.stkPush).not.toHaveBeenCalled();
  });

  it.each([undefined, '', 'short', 'has spaces in it!', 'x'.repeat(65), 'bad/chars/here1'])(
    'requires a well-formed Idempotency-Key (%p)',
    async (key) => {
      const { service, mpesa } = build();
      await expect(service.initiate('buyer-1', 'order-1', key as string | undefined)).rejects.toBeInstanceOf(BadRequestException);
      expect(mpesa.stkPush).not.toHaveBeenCalled();
    },
  );

  it('returns the same payment for a repeated key and never prompts the phone a second time', async () => {
    const { service, mpesa } = build({ existing: [payment()] });
    const result = await service.initiate('buyer-1', 'order-1', 'key-12345678');
    expect(result).toMatchObject({ id: 'pay-1', orderId: 'order-1', status: 'PENDING', amount: '20400.0000', phone: '+254712345678' });
    expect(mpesa.stkPush).not.toHaveBeenCalled();
  });

  it('refuses a key that was already used for a different order', async () => {
    const { service, mpesa } = build({ existing: [payment({ orderId: 'order-1' })] });
    await expect(service.initiate('buyer-1', 'order-2', 'key-12345678')).rejects.toBeInstanceOf(ConflictException);
    expect(mpesa.stkPush).not.toHaveBeenCalled();
  });

  it('does not expose provider internals in what it returns', async () => {
    const { service } = build({ existing: [payment({ checkoutRequestId: 'ws_CO_secret', idempotencyKey: 'key-12345678' })] });
    const result = await service.initiate('buyer-1', 'order-1', 'key-12345678');
    expect(JSON.stringify(result)).not.toContain('ws_CO_secret');
    expect(JSON.stringify(result)).not.toContain('idempotencyKey');
  });
});
