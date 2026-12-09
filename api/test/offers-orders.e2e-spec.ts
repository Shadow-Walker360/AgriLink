import { signUp, startApp, TestContext } from './helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});

const base = { crop: 'Maize', grade: 'A', quantityKg: '1000', pricePerKg: '50', county: 'Uasin Gishu', subCounty: 'Turbo' };
const offerBody = { quantityKg: '400', pricePerKg: '45', deliveryMode: 'COLLECT' };

async function setup() {
  const farmer = await signUp(ctx, 'FARMER', 'Grace Jepkemoi');
  const buyer = await signUp(ctx, 'BUYER', 'Eldoret Hotels Ltd');
  const listing = await ctx.http().post('/api/v1/listings').set(farmer.auth).send(base).expect(201);
  return { farmer, buyer, listing: listing.body };
}

async function acceptedOrder() {
  const s = await setup();
  const offer = await ctx.http().post(`/api/v1/listings/${s.listing.id}/offers`).set(s.buyer.auth).send(offerBody).expect(201);
  const accepted = await ctx.http().post(`/api/v1/offers/${offer.body.id}/accept`).set(s.farmer.auth).expect(200);
  return { ...s, offer: offer.body, order: accepted.body.order };
}

const fund = (orderId: string) => ctx.pool.query(`UPDATE orders SET status = 'CONFIRMED' WHERE id = $1`, [orderId]);

describe('offers', () => {
  it('lets a buyer make an offer and a farmer accept it, creating an order and reserving stock', async () => {
    const { listing, order, farmer } = await acceptedOrder();
    expect(order.status).toBe('AWAITING_PAYMENT');
    expect(order.orderNumber).toMatch(/^AL-\d{4}-\d{6}$/);
    expect(order.subtotal).toBe('18000.0000');
    expect(order.platformFee).toBe('360.0000');
    expect(order.total).toBe('18360.0000');
    const after = await ctx.http().get(`/api/v1/listings/${listing.id}`).expect(200);
    expect(after.body.reservedKg).toBe('400.000');
    expect(after.body.availableKg).toBe('600.000');
    const mine = await ctx.http().get('/api/v1/orders').set(farmer.auth).expect(200);
    expect(mine.body.map((o: any) => o.id)).toContain(order.id);
  });

  it('prevents offers on your own listing, over the available quantity, and by farmers', async () => {
    const { farmer, buyer, listing } = await setup();
    await ctx.http().post(`/api/v1/listings/${listing.id}/offers`).set(farmer.auth).send(offerBody).expect(403);
    await ctx
      .http()
      .post(`/api/v1/listings/${listing.id}/offers`)
      .set(buyer.auth)
      .send({ ...offerBody, quantityKg: '1001' })
      .expect(409);
    await ctx
      .http()
      .post(`/api/v1/listings/${listing.id}/offers`)
      .set(buyer.auth)
      .send({ ...offerBody, deliveryMode: 'DELIVER' })
      .expect(400);
  });

  it('allows only one waiting offer per buyer per listing', async () => {
    const { buyer, listing } = await setup();
    await ctx.http().post(`/api/v1/listings/${listing.id}/offers`).set(buyer.auth).send(offerBody).expect(201);
    await ctx.http().post(`/api/v1/listings/${listing.id}/offers`).set(buyer.auth).send(offerBody).expect(409);
  });

  it('does not let the proposer accept their own offer, or an outsider touch it', async () => {
    const { farmer, buyer, listing } = await setup();
    const outsider = await signUp(ctx, 'BUYER');
    const offer = await ctx.http().post(`/api/v1/listings/${listing.id}/offers`).set(buyer.auth).send(offerBody).expect(201);
    await ctx.http().post(`/api/v1/offers/${offer.body.id}/accept`).set(buyer.auth).expect(403);
    await ctx.http().post(`/api/v1/offers/${offer.body.id}/accept`).set(outsider.auth).expect(404);
    await ctx.http().post(`/api/v1/offers/${offer.body.id}/withdraw`).set(farmer.auth).expect(403);
  });

  it('keeps the full negotiation as linked versions instead of overwriting', async () => {
    const { farmer, buyer, listing } = await setup();
    const first = await ctx.http().post(`/api/v1/listings/${listing.id}/offers`).set(buyer.auth).send(offerBody).expect(201);
    const counter = await ctx
      .http()
      .post(`/api/v1/offers/${first.body.id}/counter`)
      .set(farmer.auth)
      .send({ quantityKg: '400', pricePerKg: '48' })
      .expect(201);
    expect(counter.body.parentOfferId).toBe(first.body.id);
    expect(counter.body.proposedBy).toBe(farmer.user.id);
    await ctx.http().post(`/api/v1/offers/${counter.body.id}/accept`).set(farmer.auth).expect(403);
    const accepted = await ctx.http().post(`/api/v1/offers/${counter.body.id}/accept`).set(buyer.auth).expect(200);
    expect(accepted.body.order.pricePerKg).toBe('48.0000');
    const thread = await ctx.http().get(`/api/v1/offers/${first.body.id}/thread`).set(buyer.auth).expect(200);
    expect(thread.body.map((o: any) => o.status)).toEqual(['COUNTERED', 'ACCEPTED']);
  });

  it('rejects, withdraws and refuses to act on closed or expired offers', async () => {
    const { farmer, buyer, listing } = await setup();
    const a = await ctx.http().post(`/api/v1/listings/${listing.id}/offers`).set(buyer.auth).send(offerBody).expect(201);
    await ctx.http().post(`/api/v1/offers/${a.body.id}/reject`).set(farmer.auth).expect(200);
    await ctx.http().post(`/api/v1/offers/${a.body.id}/accept`).set(farmer.auth).expect(409);

    const b = await ctx.http().post(`/api/v1/listings/${listing.id}/offers`).set(buyer.auth).send(offerBody).expect(201);
    await ctx.http().post(`/api/v1/offers/${b.body.id}/withdraw`).set(buyer.auth).expect(200);

    const c = await ctx.http().post(`/api/v1/listings/${listing.id}/offers`).set(buyer.auth).send(offerBody).expect(201);
    await ctx.pool.query(`UPDATE offers SET expires_at = now() - interval '1 minute' WHERE id = $1`, [c.body.id]);
    await ctx.http().post(`/api/v1/offers/${c.body.id}/accept`).set(farmer.auth).expect(409);
  });

  it('never oversells when two buyers are accepted at the same moment', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    const listing = await ctx
      .http()
      .post('/api/v1/listings')
      .set(farmer.auth)
      .send({ ...base, quantityKg: '500' })
      .expect(201);
    const buyers = await Promise.all([signUp(ctx, 'BUYER'), signUp(ctx, 'BUYER'), signUp(ctx, 'BUYER'), signUp(ctx, 'BUYER')]);
    const offers = await Promise.all(
      buyers.map((b) =>
        ctx
          .http()
          .post(`/api/v1/listings/${listing.body.id}/offers`)
          .set(b.auth)
          .send({ ...offerBody, quantityKg: '300' }),
      ),
    );
    offers.forEach((o) => expect(o.status).toBe(201));
    const results = await Promise.all(offers.map((o) => ctx.http().post(`/api/v1/offers/${o.body.id}/accept`).set(farmer.auth)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    const after = await ctx.http().get(`/api/v1/listings/${listing.body.id}`);
    expect(after.body.reservedKg).toBe('300.000');
  });
});

describe('orders', () => {
  it('shows contact numbers to the parties only after payment', async () => {
    const { order, buyer, farmer } = await acceptedOrder();
    let view = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth).expect(200);
    expect(view.body.seller.phone).toBeUndefined();
    await fund(order.id);
    view = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth).expect(200);
    expect(view.body.seller.phone).toBe(farmer.user.phone);
  });

  it('hides orders from people who are not a party', async () => {
    const { order } = await acceptedOrder();
    const stranger = await signUp(ctx, 'BUYER');
    await ctx.http().get(`/api/v1/orders/${order.id}`).set(stranger.auth).expect(404);
  });

  it('lets the buyer cancel before paying and releases the reserved stock', async () => {
    const { order, listing, buyer, farmer } = await acceptedOrder();
    await ctx.http().post(`/api/v1/orders/${order.id}/cancel`).set(farmer.auth).expect(403);
    const res = await ctx.http().post(`/api/v1/orders/${order.id}/cancel`).set(buyer.auth).send({ reason: 'changed my mind' }).expect(200);
    expect(res.body.status).toBe('CANCELLED');
    const after = await ctx.http().get(`/api/v1/listings/${listing.id}`);
    expect(after.body.reservedKg).toBe('0.000');
    await ctx.http().post(`/api/v1/orders/${order.id}/cancel`).set(buyer.auth).expect(409);
  });

  it('refuses to dispatch an unpaid order', async () => {
    const { order, farmer } = await acceptedOrder();
    await ctx.http().post(`/api/v1/orders/${order.id}/dispatch`).set(farmer.auth).expect(409);
  });

  it('runs the full fulfilment path and moves reserved stock to sold', async () => {
    const { order, listing, buyer, farmer } = await acceptedOrder();
    await fund(order.id);
    await ctx.http().post(`/api/v1/orders/${order.id}/delivered`).set(farmer.auth).send({ deliveredKg: '400' }).expect(409);
    await ctx.http().post(`/api/v1/orders/${order.id}/dispatch`).set(buyer.auth).expect(403);
    const dispatched = await ctx.http().post(`/api/v1/orders/${order.id}/dispatch`).set(farmer.auth).expect(200);
    expect(dispatched.body.status).toBe('IN_FULFILMENT');
    await ctx.http().post(`/api/v1/orders/${order.id}/accept`).set(buyer.auth).send({}).expect(409);
    await ctx.http().post(`/api/v1/orders/${order.id}/delivered`).set(farmer.auth).send({ deliveredKg: '401' }).expect(400);
    await ctx.http().post(`/api/v1/orders/${order.id}/delivered`).set(farmer.auth).send({ deliveredKg: '400' }).expect(200);
    const done = await ctx.http().post(`/api/v1/orders/${order.id}/accept`).set(buyer.auth).send({}).expect(200);
    expect(done.body.status).toBe('FULFILLED');
    const delivery = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth);
    expect(delivery.body.delivery.status).toBe('ACCEPTED');
    const after = await ctx.http().get(`/api/v1/listings/${listing.id}`);
    expect(after.body.soldKg).toBe('400.000');
    expect(after.body.reservedKg).toBe('0.000');
    expect(after.body.availableKg).toBe('600.000');
  });

  it('handles partial acceptance: only the accepted weight is sold, the rest returns to the listing', async () => {
    const { order, listing, buyer, farmer } = await acceptedOrder();
    await fund(order.id);
    await ctx.http().post(`/api/v1/orders/${order.id}/dispatch`).set(farmer.auth).expect(200);
    await ctx.http().post(`/api/v1/orders/${order.id}/delivered`).set(farmer.auth).send({ deliveredKg: '380' }).expect(200);
    await ctx.http().post(`/api/v1/orders/${order.id}/accept`).set(buyer.auth).send({ acceptedKg: '381' }).expect(400);
    const done = await ctx.http().post(`/api/v1/orders/${order.id}/accept`).set(buyer.auth).send({ acceptedKg: '350' }).expect(200);
    expect(done.body.status).toBe('FULFILLED');
    const view = await ctx.http().get(`/api/v1/orders/${order.id}`).set(buyer.auth);
    expect(view.body.delivery.status).toBe('PARTIALLY_ACCEPTED');
    const after = await ctx.http().get(`/api/v1/listings/${listing.id}`);
    expect(after.body.soldKg).toBe('350.000');
    expect(after.body.availableKg).toBe('650.000');
  });

  it('records every order transition in the history', async () => {
    const { order, buyer } = await acceptedOrder();
    await ctx.http().post(`/api/v1/orders/${order.id}/cancel`).set(buyer.auth).expect(200);
    const { rows } = await ctx.pool.query(
      `SELECT from_state, to_state FROM status_history WHERE entity_type = 'order' AND entity_id = $1 ORDER BY id`,
      [order.id],
    );
    expect(rows).toEqual([
      { from_state: null, to_state: 'AWAITING_PAYMENT' },
      { from_state: 'AWAITING_PAYMENT', to_state: 'CANCELLED' },
    ]);
  });
});
