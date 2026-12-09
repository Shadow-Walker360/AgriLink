import { PaymentsReconciler } from '../src/payments/payments.reconciler';
import { FakeDaraja } from './fake-daraja';
import { signUp, startApp, TestContext } from './helpers';

const M = {
  key: 'ck_test',
  secret: 'cs_test',
  shortcode: '174379',
  till: '5123456',
  passkey: 'test-passkey',
  callbackSecret: 'cb-secret-cb-secret-cb-secret-1',
};
const fake = new FakeDaraja({ consumerKey: M.key, consumerSecret: M.secret, shortcode: M.shortcode, passkey: M.passkey, till: M.till });
let ctx: TestContext;
let key = 0;
const idem = () => `test-key-${Date.now()}-${++key}`;

beforeAll(async () => {
  const baseUrl = await fake.start();
  ctx = await startApp({
    MPESA_ENV: 'sandbox',
    MPESA_BASE_URL: baseUrl,
    MPESA_CONSUMER_KEY: M.key,
    MPESA_CONSUMER_SECRET: M.secret,
    MPESA_SHORTCODE: M.shortcode,
    MPESA_TILL: M.till,
    MPESA_PASSKEY: M.passkey,
    MPESA_CALLBACK_BASE_URL: 'https://agrilink.example.co.ke',
    MPESA_CALLBACK_SECRET: M.callbackSecret,
  });
});
afterAll(async () => {
  await ctx.close();
  await fake.stop();
});
beforeEach(() => fake.reset());

async function orderFor(price = '50', qty = '400') {
  const farmer = await signUp(ctx, 'FARMER', 'Mary Chepkoech');
  const buyer = await signUp(ctx, 'BUYER', 'Kapsoya Greengrocers');
  const listing = await ctx
    .http()
    .post('/api/v1/listings')
    .set(farmer.auth)
    .send({ crop: 'Irish potato', grade: 'A', quantityKg: '2000', pricePerKg: price, county: 'Nandi', subCounty: 'Aldai' })
    .expect(201);
  const offer = await ctx
    .http()
    .post(`/api/v1/listings/${listing.body.id}/offers`)
    .set(buyer.auth)
    .send({ quantityKg: qty, pricePerKg: price, deliveryMode: 'COLLECT' })
    .expect(201);
  const accepted = await ctx.http().post(`/api/v1/offers/${offer.body.id}/accept`).set(farmer.auth).expect(200);
  return { farmer, buyer, listing: listing.body, order: accepted.body.order };
}

const pay = (buyer: { auth: any }, orderId: string, k = idem(), body: object = {}) =>
  ctx.http().post(`/api/v1/orders/${orderId}/pay`).set(buyer.auth).set('Idempotency-Key', k).send(body);

let receiptSeq = 0;
const nextReceipt = () => `SLF${String(++receiptSeq).padStart(3, '0')}Z8K1QX`;

const callback = (checkoutRequestId: string, code: number | string, extra: { amount?: number; receipt?: string; desc?: string } = {}) => ({
  Body: {
    stkCallback: {
      MerchantRequestID: 'mr',
      CheckoutRequestID: checkoutRequestId,
      ResultCode: code,
      ResultDesc: extra.desc ?? (String(code) === '0' ? 'The service request is processed successfully.' : 'Request failed'),
      ...(String(code) === '0'
        ? {
            CallbackMetadata: {
              Item: [
                { Name: 'Amount', Value: extra.amount },
                { Name: 'MpesaReceiptNumber', Value: extra.receipt ?? nextReceipt() },
                { Name: 'TransactionDate', Value: 20261205101500 },
                { Name: 'PhoneNumber', Value: 254712345678 },
              ],
            },
          }
        : {}),
    },
  },
});

const hook = (payload: object, secret = M.callbackSecret) => ctx.http().post(`/api/v1/webhooks/mpesa/${secret}`).send(payload);
const ledgerBalance = async (code: string) => {
  const { rows } = await ctx.pool.query(
    `SELECT COALESCE(SUM(l.debit) - SUM(l.credit), 0)::text AS net FROM journal_lines l JOIN ledger_accounts a ON a.id = l.account_id WHERE a.code = $1`,
    [code],
  );
  return rows[0].net;
};
const paymentRow = async (id: string) => (await ctx.pool.query(`SELECT * FROM payments WHERE id = $1`, [id])).rows[0];

describe('starting a payment', () => {
  it('sends a correctly formed Buy Goods STK Push and keeps the order waiting', async () => {
    const { buyer, order } = await orderFor();
    const res = await pay(buyer, order.id).expect(200);
    expect(res.body.status).toBe('PENDING');
    expect(res.body.amount).toBe('20400.0000');
    expect(fake.problems).toEqual([]);
    expect(fake.pushes).toHaveLength(1);
    expect(fake.pushes[0]).toMatchObject({
      TransactionType: 'CustomerBuyGoodsOnline',
      Amount: 20400,
      PartyB: M.till,
      BusinessShortCode: M.shortcode,
    });
    expect(fake.pushes[0].CallBackURL).toBe(`https://agrilink.example.co.ke/api/v1/webhooks/mpesa/${M.callbackSecret}`);
    const view = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth);
    expect(view.body.status).toBe('AWAITING_PAYMENT');
  });

  it('never prompts twice for the same Idempotency-Key', async () => {
    const { buyer, order } = await orderFor();
    const k = idem();
    const a = await pay(buyer, order.id, k).expect(200);
    const b = await pay(buyer, order.id, k).expect(200);
    expect(b.body.id).toBe(a.body.id);
    expect(fake.pushes).toHaveLength(1);
  });

  it('blocks a second prompt while one is waiting, and a key reused on another order', async () => {
    const one = await orderFor();
    const two = await orderFor();
    const k = idem();
    await pay(one.buyer, one.order.id, k).expect(200);
    await pay(one.buyer, one.order.id, idem()).expect(409);
    await pay(two.buyer, two.order.id, k).expect(409);
    expect(fake.pushes).toHaveLength(1);
  });

  it('needs an Idempotency-Key and a valid phone number', async () => {
    const { buyer, order } = await orderFor();
    await ctx.http().post(`/api/v1/orders/${order.id}/pay`).set(buyer.auth).send({}).expect(400);
    await pay(buyer, order.id, idem(), { phone: '12345' }).expect(400);
    expect(fake.pushes).toHaveLength(0);
  });

  it('only lets the buyer of the order pay, and only buyers read the payment', async () => {
    const { buyer, farmer, order } = await orderFor();
    const stranger = await signUp(ctx, 'BUYER');
    await pay(stranger, order.id).expect(404);
    await ctx.http().post(`/api/v1/orders/${order.id}/pay`).set(farmer.auth).set('Idempotency-Key', idem()).send({}).expect(403);
    const made = await pay(buyer, order.id).expect(200);
    await ctx.http().get(`/api/v1/payments/${made.body.id}`).set(stranger.auth).expect(404);
    await ctx.http().get(`/api/v1/payments/${made.body.id}`).set(buyer.auth).expect(200);
  });

  it('marks the payment failed when Safaricom rejects the request, and lets the buyer try again', async () => {
    const { buyer, order } = await orderFor();
    fake.pushMode = 'reject';
    await pay(buyer, order.id).expect(400);
    fake.pushMode = 'ok';
    const retry = await pay(buyer, order.id).expect(200);
    expect(retry.body.status).toBe('PENDING');
  });

  it('flags the payment for review, instead of failing it, when we cannot tell if Safaricom got the request', async () => {
    const { buyer, order } = await orderFor();
    fake.pushMode = 'drop';
    const res = await pay(buyer, order.id);
    expect(res.status).toBe(503);
    const { rows } = await ctx.pool.query(`SELECT status FROM payments WHERE order_id = $1`, [order.id]);
    expect(rows[0].status).toBe('REQUIRES_REVIEW');
  });
});

describe('callbacks', () => {
  async function pending() {
    const s = await orderFor();
    const made = await pay(s.buyer, s.order.id).expect(200);
    const row = await paymentRow(made.body.id);
    return { ...s, payment: made.body, checkout: row.checkout_request_id as string };
  }

  it('confirms the order and records the money once a success is verified with Safaricom', async () => {
    const { buyer, farmer, order, payment, checkout } = await pending();
    fake.setResult(checkout, '0', 'The service request is processed successfully.');
    await hook(callback(checkout, 0, { amount: 20400 })).expect(200);
    const row = await paymentRow(payment.id);
    expect(row.status).toBe('SUCCEEDED');
    expect(row.provider_reference).toMatch(/^SLF\d{3}Z8K1QX$/);
    const view = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth);
    expect(view.body.status).toBe('CONFIRMED');
    expect(view.body.seller.phone).toBe(farmer.user.phone);
    expect(await ledgerBalance('MPESA_CLEARING')).toBe('20400.0000');
    expect(await ledgerBalance('ORDER_FUNDS_HELD')).toBe('-20400.0000');
  });

  it('ignores a repeated callback: money is recorded once', async () => {
    const { payment, checkout } = await pending();
    fake.setResult(checkout, '0');
    await hook(callback(checkout, 0, { amount: 20400 })).expect(200);
    await hook(callback(checkout, 0, { amount: 20400 })).expect(200);
    const { rows } = await ctx.pool.query(`SELECT count(*)::int AS n FROM journal_entries WHERE payment_id = $1`, [payment.id]);
    expect(rows[0].n).toBe(1);
  });

  it('rejects a wrong secret and changes nothing', async () => {
    const { payment, checkout } = await pending();
    fake.setResult(checkout, '0');
    await hook(callback(checkout, 0, { amount: 20400 }), 'not-the-secret-not-the-secret-xx').expect(404);
    expect((await paymentRow(payment.id)).status).toBe('PENDING');
  });

  it('does not trust a success that Safaricom says failed', async () => {
    const { payment, checkout } = await pending();
    fake.setResult(checkout, '1032', 'Request cancelled by user');
    await hook(callback(checkout, 0, { amount: 20400 })).expect(200);
    const row = await paymentRow(payment.id);
    expect(row.status).toBe('PENDING');
    const { rows } = await ctx.pool.query(`SELECT count(*)::int AS n FROM journal_entries WHERE payment_id = $1`, [payment.id]);
    expect(rows[0].n).toBe(0);
  });

  it('leaves the payment pending when Safaricom cannot confirm yet, then settles it on the next check', async () => {
    const { payment, order, buyer, checkout } = await pending();
    await hook(callback(checkout, 0, { amount: 20400 })).expect(200);
    expect((await paymentRow(payment.id)).status).toBe('PENDING');

    fake.setResult(checkout, '0');
    await ctx.pool.query(`UPDATE payments SET created_at = now() - interval '5 minutes' WHERE id = $1`, [payment.id]);
    const result = await ctx.app.get(PaymentsReconciler).runOnce();
    expect(result?.resolved).toBe(1);
    expect((await paymentRow(payment.id)).status).toBe('SUCCEEDED');
    const view = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth);
    expect(view.body.status).toBe('CONFIRMED');
  });

  it('shows the buyer a plain reason when they cancel or run out of balance, and allows a retry', async () => {
    const { buyer, order, payment, checkout } = await pending();
    await hook(callback(checkout, 1032)).expect(200);
    const row = await paymentRow(payment.id);
    expect(row.status).toBe('FAILED');
    expect(row.failure_reason).toBe('You cancelled the payment on your phone');
    const view = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth);
    expect(view.body.status).toBe('AWAITING_PAYMENT');
    const again = await pay(buyer, order.id).expect(200);
    expect(again.body.id).not.toBe(payment.id);
  });

  it('holds a payment for review when the amount paid differs from the amount asked', async () => {
    const { payment, order, buyer, checkout } = await pending();
    fake.setResult(checkout, '0');
    await hook(callback(checkout, 0, { amount: 20399 })).expect(200);
    const row = await paymentRow(payment.id);
    expect(row.status).toBe('REQUIRES_REVIEW');
    expect(row.failure_reason).toContain('Amount mismatch');
    const view = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth);
    expect(view.body.status).toBe('AWAITING_PAYMENT');
  });

  it('records money that arrives after the order was cancelled and queues a refund', async () => {
    const { payment, order, buyer, checkout } = await pending();
    await ctx.pool.query(`UPDATE payments SET status = 'EXPIRED' WHERE id = $1`, [payment.id]);
    await ctx.http().post(`/api/v1/orders/${order.id}/cancel`).set(buyer.auth).expect(200);
    fake.setResult(checkout, '0');
    const before = await ledgerBalance('MPESA_CLEARING');
    await hook(callback(checkout, 0, { amount: 20400 })).expect(200);
    expect((await paymentRow(payment.id)).status).toBe('REFUND_PENDING');
    expect(Number(await ledgerBalance('MPESA_CLEARING')) - Number(before)).toBe(20400);
    const view = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth);
    expect(view.body.status).toBe('CANCELLED');
  });

  it('stores callbacks that match no payment instead of dropping them', async () => {
    await hook(callback('ws_CO_unknown', 0, { amount: 500 })).expect(200);
    const { rows } = await ctx.pool.query(`SELECT count(*)::int AS n FROM provider_events WHERE event_id = 'ws_CO_unknown:0'`);
    expect(rows[0].n).toBe(1);
  });

  it('survives malformed callback bodies', async () => {
    await hook({}).expect(200);
    await hook({ Body: { stkCallback: {} } }).expect(200);
  });
});

describe('housekeeping', () => {
  it('stops the buyer cancelling while a payment is in flight', async () => {
    const { buyer, order } = await orderFor();
    await pay(buyer, order.id).expect(200);
    await ctx.http().post(`/api/v1/orders/${order.id}/cancel`).set(buyer.auth).expect(409);
  });

  it('expires payments nobody answered and flags requests that never completed', async () => {
    const { buyer, order } = await orderFor();
    const made = await pay(buyer, order.id).expect(200);
    await ctx.pool.query(`UPDATE payments SET created_at = now() - interval '15 minutes' WHERE id = $1`, [made.body.id]);
    const first = await ctx.app.get(PaymentsReconciler).runOnce();
    expect(first?.expired).toBeGreaterThanOrEqual(1);
    expect((await paymentRow(made.body.id)).status).toBe('EXPIRED');

    const other = await orderFor();
    fake.pushMode = 'drop';
    await pay(other.buyer, other.order.id);
    await ctx.pool.query(`UPDATE payments SET status = 'CREATED', created_at = now() - interval '5 minutes' WHERE order_id = $1`, [
      other.order.id,
    ]);
    const second = await ctx.app.get(PaymentsReconciler).runOnce();
    expect(second?.flagged).toBeGreaterThanOrEqual(1);
  });

  it('cancels orders left unpaid past the window and returns the stock', async () => {
    const { order, listing, buyer } = await orderFor();
    await ctx.pool.query(`UPDATE orders SET created_at = now() - interval '2 hours' WHERE id = $1`, [order.id]);
    const result = await ctx.app.get(PaymentsReconciler).runOnce();
    expect(result?.cancelledOrders).toBeGreaterThanOrEqual(1);
    const view = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth);
    expect(view.body.status).toBe('CANCELLED');
    const after = await ctx.http().get(`/api/v1/listings/${listing.id}`);
    expect(after.body.reservedKg).toBe('0.000');
  });

  it('keeps an unpaid order alive while a payment is still pending', async () => {
    const { order, buyer } = await orderFor();
    await pay(buyer, order.id).expect(200);
    await ctx.pool.query(`UPDATE orders SET created_at = now() - interval '2 hours' WHERE id = $1`, [order.id]);
    await ctx.app.get(PaymentsReconciler).runOnce();
    const view = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth);
    expect(view.body.status).toBe('AWAITING_PAYMENT');
  });
});

describe('Paybill sandbox testing', () => {
  it("sends the transaction type it is configured with, so Safaricom's Paybill test shortcode can be used before going live", async () => {
    const payBillFake = new FakeDaraja({
      consumerKey: M.key,
      consumerSecret: M.secret,
      shortcode: M.shortcode,
      passkey: M.passkey,
      till: M.shortcode,
      transactionType: 'CustomerPayBillOnline',
    });
    const url = await payBillFake.start();
    const sandbox = await startApp({
      MPESA_ENV: 'sandbox',
      MPESA_BASE_URL: url,
      MPESA_CONSUMER_KEY: M.key,
      MPESA_CONSUMER_SECRET: M.secret,
      MPESA_SHORTCODE: M.shortcode,
      MPESA_TILL: M.shortcode,
      MPESA_PASSKEY: M.passkey,
      MPESA_TRANSACTION_TYPE: 'CustomerPayBillOnline',
      MPESA_CALLBACK_BASE_URL: 'https://agrilink.example.co.ke',
      MPESA_CALLBACK_SECRET: M.callbackSecret,
    });
    try {
      const farmer = await signUp(sandbox, 'FARMER');
      const buyer = await signUp(sandbox, 'BUYER');
      const l = await sandbox
        .http()
        .post('/api/v1/listings')
        .set(farmer.auth)
        .send({ crop: 'Maize', grade: 'A', quantityKg: '500', pricePerKg: '50', county: 'Nandi', subCounty: 'Aldai' })
        .expect(201);
      const o = await sandbox
        .http()
        .post(`/api/v1/listings/${l.body.id}/offers`)
        .set(buyer.auth)
        .send({ quantityKg: '100', pricePerKg: '50', deliveryMode: 'COLLECT' })
        .expect(201);
      const order = (await sandbox.http().post(`/api/v1/offers/${o.body.id}/accept`).set(farmer.auth).expect(200)).body.order;
      await sandbox
        .http()
        .post(`/api/v1/orders/${order.id}/pay`)
        .set(buyer.auth)
        .set('Idempotency-Key', 'paybill-test-key-1')
        .send({})
        .expect(200);
      expect(payBillFake.problems).toEqual([]);
      expect(payBillFake.pushes[0]).toMatchObject({ TransactionType: 'CustomerPayBillOnline', PartyB: M.shortcode });
    } finally {
      await sandbox.close();
      await payBillFake.stop();
    }
  });
});

describe('when payments are not configured', () => {
  it('refuses to take payment instead of pretending', async () => {
    const bare = await startApp({
      MPESA_ENV: undefined,
      MPESA_BASE_URL: undefined,
      MPESA_CONSUMER_KEY: undefined,
      MPESA_CONSUMER_SECRET: undefined,
      MPESA_SHORTCODE: undefined,
      MPESA_TILL: undefined,
      MPESA_PASSKEY: undefined,
      MPESA_CALLBACK_BASE_URL: undefined,
      MPESA_CALLBACK_SECRET: undefined,
    });
    try {
      const farmer = await signUp(bare, 'FARMER');
      const buyer = await signUp(bare, 'BUYER');
      const l = await bare
        .http()
        .post('/api/v1/listings')
        .set(farmer.auth)
        .send({ crop: 'Maize', grade: 'A', quantityKg: '100', pricePerKg: '50', county: 'Nandi', subCounty: 'Aldai' });
      const o = await bare
        .http()
        .post(`/api/v1/listings/${l.body.id}/offers`)
        .set(buyer.auth)
        .send({ quantityKg: '10', pricePerKg: '50', deliveryMode: 'COLLECT' });
      const acc = await bare.http().post(`/api/v1/offers/${o.body.id}/accept`).set(farmer.auth);
      const res = await bare
        .http()
        .post(`/api/v1/orders/${acc.body.order.id}/pay`)
        .set(buyer.auth)
        .set('Idempotency-Key', 'abcdefgh1234')
        .send({});
      expect(res.status).toBe(503);
      await bare.http().post(`/api/v1/webhooks/mpesa/anything-at-all-anything-at-all`).send({}).expect(404);
    } finally {
      await bare.close();
    }
  });
});
