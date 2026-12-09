import * as argon2 from 'argon2';
import { FakeDaraja } from './fake-daraja';
import { phone, signUp, startApp, TestContext } from './helpers';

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
let admin: { auth: { Authorization: string }; id: string };
let seq = 0;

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
  admin = await makeAdmin();
});
afterAll(async () => {
  await ctx.close();
  await fake.stop();
});
beforeEach(() => fake.reset());

async function makeAdmin() {
  const number = phone();
  const hash = await argon2.hash('admin password long', { type: argon2.argon2id });
  const { rows } = await ctx.pool.query(
    `INSERT INTO users (full_name, phone, password_hash, role, verification) VALUES ('Site Admin', $1, $2, 'ADMIN', 'VERIFIED') RETURNING id`,
    [number.replace(/^0/, '+254'), hash],
  );
  const login = await ctx.http().post('/api/v1/auth/login').send({ identifier: number, password: 'admin password long' }).expect(200);
  return { id: rows[0].id as string, auth: { Authorization: `Bearer ${login.body.accessToken}` } };
}

const receipt = () => `PAY${String(++seq).padStart(3, '0')}ABCDE`;

/** Creates a farmer, buyer, listing, accepted offer, and pays it through the real payment flow. */
async function paidOrder(qty = '400', price = '50') {
  const farmer = await signUp(ctx, 'FARMER', 'Joyce Rotich');
  const buyer = await signUp(ctx, 'BUYER', 'Moi Avenue Traders');
  const listing = await ctx
    .http()
    .post('/api/v1/listings')
    .set(farmer.auth)
    .send({ crop: 'Maize', grade: 'A', quantityKg: '2000', pricePerKg: price, county: 'Uasin Gishu', subCounty: 'Moiben' })
    .expect(201);
  const offer = await ctx
    .http()
    .post(`/api/v1/listings/${listing.body.id}/offers`)
    .set(buyer.auth)
    .send({ quantityKg: qty, pricePerKg: price, deliveryMode: 'COLLECT' })
    .expect(201);
  const order = (await ctx.http().post(`/api/v1/offers/${offer.body.id}/accept`).set(farmer.auth).expect(200)).body.order;
  const made = await ctx
    .http()
    .post(`/api/v1/orders/${order.id}/pay`)
    .set(buyer.auth)
    .set('Idempotency-Key', `key-${Date.now()}-${++seq}`)
    .send({})
    .expect(200);
  const { rows } = await ctx.pool.query(`SELECT checkout_request_id FROM payments WHERE id = $1`, [made.body.id]);
  const checkout = rows[0].checkout_request_id as string;
  fake.setResult(checkout, '0');
  await ctx
    .http()
    .post(`/api/v1/webhooks/mpesa/${M.callbackSecret}`)
    .send({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr',
          CheckoutRequestID: checkout,
          ResultCode: 0,
          ResultDesc: 'ok',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: Number(order.total) },
              { Name: 'MpesaReceiptNumber', Value: receipt() },
            ],
          },
        },
      },
    })
    .expect(200);
  return { farmer, buyer, listing: listing.body, order, payment: made.body };
}

async function delivered(s: Awaited<ReturnType<typeof paidOrder>>, kg: string) {
  await ctx.http().post(`/api/v1/orders/${s.order.id}/dispatch`).set(s.farmer.auth).expect(200);
  await ctx.http().post(`/api/v1/orders/${s.order.id}/delivered`).set(s.farmer.auth).send({ deliveredKg: kg }).expect(200);
}

/** Net debit balance per account for one order. */
async function orderLedger(orderId: string) {
  const { rows } = await ctx.pool.query(
    `SELECT a.code, (COALESCE(SUM(l.debit),0) - COALESCE(SUM(l.credit),0))::numeric AS net
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN ledger_accounts a ON a.id = l.account_id
      WHERE e.order_id = $1 GROUP BY a.code`,
    [orderId],
  );
  return Object.fromEntries(rows.map((r) => [r.code.replace(/:.*/, ''), Number(r.net)]));
}

describe('farmer settlement', () => {
  it('pays the farmer the goods value, keeps the fee, and closes the order', async () => {
    const s = await paidOrder();
    await delivered(s, '400');
    await ctx.http().post(`/api/v1/orders/${s.order.id}/accept`).set(s.buyer.auth).send({}).expect(200);

    const pending = await ctx.http().get('/api/v1/admin/settlements?status=PENDING_APPROVAL').set(admin.auth).expect(200);
    const settlement = pending.body.find((x: any) => x.orderId === s.order.id);
    expect(settlement).toMatchObject({
      grossAmount: '20400.0000',
      feeAmount: '400.0000',
      netAmount: '20000.0000',
      status: 'PENDING_APPROVAL',
    });

    await ctx.http().post(`/api/v1/admin/settlements/${settlement.id}/pay`).set(admin.auth).send({ payoutReference: 'bad' }).expect(400);
    await ctx
      .http()
      .post(`/api/v1/admin/settlements/${settlement.id}/pay`)
      .set(admin.auth)
      .send({ payoutReference: 'SLF9Z8K1QX' })
      .expect(200);
    await ctx
      .http()
      .post(`/api/v1/admin/settlements/${settlement.id}/pay`)
      .set(admin.auth)
      .send({ payoutReference: 'SLF9Z8K1QX' })
      .expect(409);

    const order = await ctx.http().get(`/api/v1/orders/${s.order.id}`).set(s.buyer.auth);
    expect(order.body.status).toBe('CLOSED');

    // Everything the buyer paid is accounted for: 20,000 went out to the farmer, 400 is the platform's fee.
    const ledger = await orderLedger(s.order.id);
    expect(ledger).toMatchObject({ MPESA_CLEARING: 400, ORDER_FUNDS_HELD: 0, SELLER_PAYABLE: 0, COMMISSION_REVENUE: -400 });
  });

  it('refunds the buyer for the part that was not accepted', async () => {
    const s = await paidOrder();
    await delivered(s, '380');
    await ctx.http().post(`/api/v1/orders/${s.order.id}/accept`).set(s.buyer.auth).send({ acceptedKg: '350' }).expect(200);

    const settlements = await ctx.http().get('/api/v1/admin/settlements').set(admin.auth);
    const settlement = settlements.body.find((x: any) => x.orderId === s.order.id);
    expect(settlement).toMatchObject({ netAmount: '17500.0000', feeAmount: '350.0000', grossAmount: '17850.0000' });

    const refunds = await ctx.http().get('/api/v1/admin/refunds?status=PENDING').set(admin.auth);
    const refund = refunds.body.find((r: any) => r.orderId === s.order.id);
    expect(refund.amount).toBe('2550.0000');

    await ctx
      .http()
      .post(`/api/v1/admin/settlements/${settlement.id}/pay`)
      .set(admin.auth)
      .send({ payoutReference: 'SLF1A8K1QX' })
      .expect(200);
    await ctx.http().post(`/api/v1/admin/refunds/${refund.id}/pay`).set(admin.auth).send({ payoutReference: 'SLF2B8K1QX' }).expect(200);
    await ctx.http().post(`/api/v1/admin/refunds/${refund.id}/pay`).set(admin.auth).send({ payoutReference: 'SLF2B8K1QX' }).expect(409);

    const ledger = await orderLedger(s.order.id);
    expect(ledger).toMatchObject({
      MPESA_CLEARING: 350,
      ORDER_FUNDS_HELD: 0,
      SELLER_PAYABLE: 0,
      BUYER_REFUNDS_PAYABLE: 0,
      COMMISSION_REVENUE: -350,
    });
  });
});

describe('disputes', () => {
  it('lets the buyer raise a dispute on a paid order and freezes the order', async () => {
    const s = await paidOrder();
    await delivered(s, '400');
    const raised = await ctx
      .http()
      .post(`/api/v1/orders/${s.order.id}/disputes`)
      .set(s.buyer.auth)
      .send({ reason: 'The bags were half full and the potatoes were rotten' })
      .expect(201);
    expect(raised.body.status).toBe('OPEN');
    await ctx.http().post(`/api/v1/orders/${s.order.id}/accept`).set(s.buyer.auth).send({}).expect(409);
    await ctx
      .http()
      .post(`/api/v1/orders/${s.order.id}/disputes`)
      .set(s.farmer.auth)
      .send({ reason: 'The buyer is lying about the bags' })
      .expect(409);
    const view = await ctx.http().get(`/api/v1/orders/${s.order.id}`).set(s.buyer.auth);
    expect(view.body.status).toBe('DISPUTED');
  });

  it('refunds the buyer in full when the dispute is ruled in their favour, and frees the stock', async () => {
    const s = await paidOrder();
    await delivered(s, '400');
    const d = await ctx
      .http()
      .post(`/api/v1/orders/${s.order.id}/disputes`)
      .set(s.buyer.auth)
      .send({ reason: 'Goods were spoiled on arrival at the shop' })
      .expect(201);
    const ruled = await ctx
      .http()
      .post(`/api/v1/admin/disputes/${d.body.id}/resolve`)
      .set(admin.auth)
      .send({ outcome: 'REFUND_BUYER', note: 'Photos show spoiled produce' })
      .expect(200);
    expect(ruled.body.status).toBe('RESOLVED');
    await ctx
      .http()
      .post(`/api/v1/admin/disputes/${d.body.id}/resolve`)
      .set(admin.auth)
      .send({ outcome: 'REFUND_BUYER', note: 'again please' })
      .expect(409);

    const order = await ctx.http().get(`/api/v1/orders/${s.order.id}`).set(s.buyer.auth);
    expect(order.body.status).toBe('CANCELLED');
    const listing = await ctx.http().get(`/api/v1/listings/${s.listing.id}`);
    expect(listing.body.reservedKg).toBe('0.000');

    const refunds = await ctx.http().get('/api/v1/admin/refunds?status=PENDING').set(admin.auth);
    const refund = refunds.body.find((r: any) => r.orderId === s.order.id);
    expect(refund.amount).toBe('20400.0000');
    await ctx.http().post(`/api/v1/admin/refunds/${refund.id}/pay`).set(admin.auth).send({ payoutReference: 'SLF3C8K1QX' }).expect(200);
    expect(await orderLedger(s.order.id)).toMatchObject({ MPESA_CLEARING: 0, ORDER_FUNDS_HELD: 0, BUYER_REFUNDS_PAYABLE: 0 });
  });

  it('pays the farmer when the dispute is ruled in their favour', async () => {
    const s = await paidOrder();
    await delivered(s, '400');
    const d = await ctx
      .http()
      .post(`/api/v1/orders/${s.order.id}/disputes`)
      .set(s.farmer.auth)
      .send({ reason: 'Buyer refuses to confirm receipt of the goods' })
      .expect(201);
    const ruled = await ctx
      .http()
      .post(`/api/v1/admin/disputes/${d.body.id}/resolve`)
      .set(admin.auth)
      .send({ outcome: 'PAY_SELLER', acceptedKg: '400', note: 'Delivery confirmed by driver' })
      .expect(200);
    expect(ruled.body.refundBuyer).toBe(false);
    const settlements = await ctx.http().get('/api/v1/admin/settlements?status=PENDING_APPROVAL').set(admin.auth);
    const settlement = settlements.body.find((x: any) => x.orderId === s.order.id);
    expect(settlement.netAmount).toBe('20000.0000');
    await ctx
      .http()
      .post(`/api/v1/admin/settlements/${settlement.id}/pay`)
      .set(admin.auth)
      .send({ payoutReference: 'SLF4D8K1QX' })
      .expect(200);
  });

  it('will not pay the seller when no delivery was recorded', async () => {
    const s = await paidOrder();
    const d = await ctx
      .http()
      .post(`/api/v1/orders/${s.order.id}/disputes`)
      .set(s.buyer.auth)
      .send({ reason: 'Seller never brought the goods at all' })
      .expect(201);
    await ctx
      .http()
      .post(`/api/v1/admin/disputes/${d.body.id}/resolve`)
      .set(admin.auth)
      .send({ outcome: 'PAY_SELLER', note: 'checking something here' })
      .expect(400);
  });

  it('only allows disputes on paid, unaccepted orders by their own parties', async () => {
    const unpaid = await (async () => {
      const farmer = await signUp(ctx, 'FARMER');
      const buyer = await signUp(ctx, 'BUYER');
      const l = await ctx
        .http()
        .post('/api/v1/listings')
        .set(farmer.auth)
        .send({ crop: 'Beans', grade: 'B', quantityKg: '100', pricePerKg: '120', county: 'Nandi', subCounty: 'Aldai' })
        .expect(201);
      const o = await ctx
        .http()
        .post(`/api/v1/listings/${l.body.id}/offers`)
        .set(buyer.auth)
        .send({ quantityKg: '10', pricePerKg: '120', deliveryMode: 'COLLECT' })
        .expect(201);
      const order = (await ctx.http().post(`/api/v1/offers/${o.body.id}/accept`).set(farmer.auth).expect(200)).body.order;
      return { farmer, buyer, order };
    })();
    await ctx
      .http()
      .post(`/api/v1/orders/${unpaid.order.id}/disputes`)
      .set(unpaid.buyer.auth)
      .send({ reason: 'Trying to dispute before paying' })
      .expect(409);

    const s = await paidOrder();
    const stranger = await signUp(ctx, 'BUYER');
    await ctx
      .http()
      .post(`/api/v1/orders/${s.order.id}/disputes`)
      .set(stranger.auth)
      .send({ reason: 'I am not even part of this order' })
      .expect(404);
    await ctx.http().post(`/api/v1/orders/${s.order.id}/disputes`).set(s.buyer.auth).send({ reason: 'short' }).expect(400);
  });
});

describe('administration', () => {
  it('keeps every admin route away from farmers, buyers and anonymous callers', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    const buyer = await signUp(ctx, 'BUYER');
    for (const path of ['overview', 'users', 'settlements', 'refunds', 'disputes', 'payments/review', 'ledger/trial-balance']) {
      await ctx.http().get(`/api/v1/admin/${path}`).expect(401);
      await ctx.http().get(`/api/v1/admin/${path}`).set(farmer.auth).expect(403);
      await ctx.http().get(`/api/v1/admin/${path}`).set(buyer.auth).expect(403);
      await ctx.http().get(`/api/v1/admin/${path}`).set(admin.auth).expect(200);
    }
  });

  it('verifies a farmer so buyers see the badge, and suspends accounts instantly', async () => {
    const farmer = await signUp(ctx, 'FARMER', 'Verify Me');
    const listing = await ctx
      .http()
      .post('/api/v1/listings')
      .set(farmer.auth)
      .send({ crop: 'Wheat', grade: 'A', quantityKg: '100', pricePerKg: '60', county: 'Uasin Gishu', subCounty: 'Soy' })
      .expect(201);
    await ctx.http().post(`/api/v1/admin/users/${farmer.user.id}`).set(admin.auth).send({ verification: 'VERIFIED' }).expect(200);
    const view = await ctx.http().get(`/api/v1/listings/${listing.body.id}`);
    expect(view.body.seller.verified).toBe(true);

    await ctx.http().post(`/api/v1/admin/users/${farmer.user.id}`).set(admin.auth).send({ status: 'SUSPENDED' }).expect(200);
    await ctx.http().get('/api/v1/auth/me').set(farmer.auth).expect(401);
    await ctx.http().post(`/api/v1/admin/users/${admin.id}`).set(admin.auth).send({ status: 'SUSPENDED' }).expect(409);
    await ctx.http().post(`/api/v1/admin/users/${farmer.user.id}`).set(admin.auth).send({ role: 'ADMIN' }).expect(400);
  });

  it('settles a payment that automation could not confirm, once an admin has checked the till statement', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    const buyer = await signUp(ctx, 'BUYER');
    const l = await ctx
      .http()
      .post('/api/v1/listings')
      .set(farmer.auth)
      .send({ crop: 'Onions', grade: 'A', quantityKg: '500', pricePerKg: '80', county: 'Nandi', subCounty: 'Aldai' })
      .expect(201);
    const o = await ctx
      .http()
      .post(`/api/v1/listings/${l.body.id}/offers`)
      .set(buyer.auth)
      .send({ quantityKg: '100', pricePerKg: '80', deliveryMode: 'COLLECT' })
      .expect(201);
    const order = (await ctx.http().post(`/api/v1/offers/${o.body.id}/accept`).set(farmer.auth).expect(200)).body.order;
    fake.pushMode = 'drop';
    await ctx
      .http()
      .post(`/api/v1/orders/${order.id}/pay`)
      .set(buyer.auth)
      .set('Idempotency-Key', `key-review-${++seq}`)
      .send({})
      .expect(503);

    const queue = await ctx.http().get('/api/v1/admin/payments/review').set(admin.auth).expect(200);
    const payment = queue.body.find((p: any) => p.orderId === order.id);
    expect(payment).toBeDefined();
    await ctx
      .http()
      .post(`/api/v1/admin/payments/${payment.id}/review`)
      .set(admin.auth)
      .send({ action: 'CONFIRM', note: 'Seen on the till statement' })
      .expect(400);
    const done = await ctx
      .http()
      .post(`/api/v1/admin/payments/${payment.id}/review`)
      .set(admin.auth)
      .send({ action: 'CONFIRM', receipt: receipt(), note: 'Seen on the till statement' })
      .expect(200);
    expect(done.body.outcome).toBe('confirmed');
    const view = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth);
    expect(view.body.status).toBe('CONFIRMED');
    expect((await orderLedger(order.id)).MPESA_CLEARING).toBe(Number(order.total));
    await ctx
      .http()
      .post(`/api/v1/admin/payments/${payment.id}/review`)
      .set(admin.auth)
      .send({ action: 'REJECT', note: 'second go at it' })
      .expect(409);
  });

  it('queues a refund when money arrives for an order that was already cancelled', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    const buyer = await signUp(ctx, 'BUYER');
    const l = await ctx
      .http()
      .post('/api/v1/listings')
      .set(farmer.auth)
      .send({ crop: 'Kale (sukuma wiki)', grade: 'A', quantityKg: '300', pricePerKg: '40', county: 'Nandi', subCounty: 'Aldai' })
      .expect(201);
    const o = await ctx
      .http()
      .post(`/api/v1/listings/${l.body.id}/offers`)
      .set(buyer.auth)
      .send({ quantityKg: '100', pricePerKg: '40', deliveryMode: 'COLLECT' })
      .expect(201);
    const order = (await ctx.http().post(`/api/v1/offers/${o.body.id}/accept`).set(farmer.auth).expect(200)).body.order;
    const made = await ctx
      .http()
      .post(`/api/v1/orders/${order.id}/pay`)
      .set(buyer.auth)
      .set('Idempotency-Key', `key-late-${++seq}`)
      .send({})
      .expect(200);
    const { rows } = await ctx.pool.query(`SELECT checkout_request_id FROM payments WHERE id = $1`, [made.body.id]);
    await ctx.pool.query(`UPDATE payments SET status = 'EXPIRED' WHERE id = $1`, [made.body.id]);
    await ctx.http().post(`/api/v1/orders/${order.id}/cancel`).set(buyer.auth).expect(200);
    fake.setResult(rows[0].checkout_request_id, '0');
    await ctx
      .http()
      .post(`/api/v1/webhooks/mpesa/${M.callbackSecret}`)
      .send({
        Body: {
          stkCallback: {
            CheckoutRequestID: rows[0].checkout_request_id,
            ResultCode: 0,
            ResultDesc: 'ok',
            CallbackMetadata: {
              Item: [
                { Name: 'Amount', Value: Number(order.total) },
                { Name: 'MpesaReceiptNumber', Value: receipt() },
              ],
            },
          },
        },
      })
      .expect(200);
    const refunds = await ctx.http().get('/api/v1/admin/refunds?status=PENDING').set(admin.auth);
    const late = refunds.body.find((r: any) => r.orderId === order.id);
    expect(late?.amount).toBe(`${Number(order.total)}.0000`);
    await ctx.http().post(`/api/v1/admin/refunds/${late.id}/pay`).set(admin.auth).send({ payoutReference: 'SLF7G8K1QX' }).expect(200);
    const { rows: paid } = await ctx.pool.query(`SELECT status FROM payments WHERE id = $1`, [made.body.id]);
    expect(paid[0].status).toBe('REFUNDED');
  });

  it('shows what needs attention and keeps the whole ledger balanced', async () => {
    const overview = await ctx.http().get('/api/v1/admin/overview').set(admin.auth).expect(200);
    expect(overview.body.needsAttention).toEqual(
      expect.objectContaining({
        paymentsToReview: expect.any(Number),
        openDisputes: expect.any(Number),
        settlementsToPay: expect.any(Number),
        refundsToPay: expect.any(Number),
      }),
    );
    const tb = await ctx.http().get('/api/v1/admin/ledger/trial-balance').set(admin.auth).expect(200);
    expect(tb.body.balanced).toBe(true);
    expect(Number(tb.body.totalDebit)).toBeGreaterThan(0);
  });
});
