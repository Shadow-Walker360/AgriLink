import { phone, signUp, startApp, TestContext } from './helpers';

const SECRET = 'ussd-secret-ussd-secret-ussd-1';
let ctx: TestContext;

beforeAll(async () => {
  ctx = await startApp({ USSD_SECRET: SECRET });
});
afterAll(async () => {
  await ctx.close();
});

const e164 = (local: string) => local.replace(/^0/, '+254');
const dial = (number: string, text: string, secret = SECRET) =>
  ctx
    .http()
    .post(`/api/v1/webhooks/ussd/${secret}`)
    .type('form')
    .send({ sessionId: 'ATUid_1', serviceCode: '*384#', phoneNumber: number, text });

async function ussdFarmer() {
  const number = e164(phone());
  await dial(number, '').expect(200);
  await dial(number, '1*Jane Cheptoo*2*Aldai').expect(200);
  return number;
}

describe('USSD access', () => {
  it('hides the endpoint without the right secret, or when no secret is configured', async () => {
    await dial('+254711000001', '', 'wrong-secret-wrong-secret-wr').expect(404);
    const bare = await startApp({ USSD_SECRET: undefined });
    try {
      await bare.http().post(`/api/v1/webhooks/ussd/${SECRET}`).type('form').send({ phoneNumber: '+254711000001', text: '' }).expect(404);
    } finally {
      await bare.close();
    }
  });

  it('answers in plain text that starts with CON or END and fits one screen', async () => {
    const res = await dial('+254711000002', '').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.text).toMatch(/^(CON|END) /);
    expect(res.text.length).toBeLessThanOrEqual(182);
  });

  it('refuses unreadable phone numbers politely', async () => {
    const res = await dial('not-a-number', '').expect(200);
    expect(res.text).toMatch(/^END /);
  });
});

describe('USSD registration', () => {
  it('creates a farmer account from the phone, with no password needed', async () => {
    const number = e164(phone());
    const welcome = await dial(number, '');
    expect(welcome.text).toContain('Create farmer account');
    expect((await dial(number, '1')).text).toMatch(/full name/i);
    expect((await dial(number, '1*Jane Cheptoo')).text).toContain('Nandi');
    expect((await dial(number, '1*Jane Cheptoo*2')).text).toMatch(/sub-county/i);
    const done = await dial(number, '1*Jane Cheptoo*2*Aldai');
    expect(done.text).toMatch(/^END Karibu Jane/);
    const { rows } = await ctx.pool.query(`SELECT role, county, sub_county, ussd_only, password_hash FROM users WHERE phone = $1`, [
      number,
    ]);
    expect(rows[0]).toEqual({ role: 'FARMER', county: 'Nandi', sub_county: 'Aldai', ussd_only: true, password_hash: null });
    expect((await dial(number, '')).text).toContain('Sell produce');
  });

  it('rejects a bad county choice and does not create anything', async () => {
    const number = e164(phone());
    const res = await dial(number, '1*Someone*9*Place');
    expect(res.text).toMatch(/^END Details/);
    const { rows } = await ctx.pool.query(`SELECT 1 FROM users WHERE phone = $1`, [number]);
    expect(rows).toHaveLength(0);
  });

  it('cannot be used to log in on the web, since there is no password', async () => {
    const number = await ussdFarmer();
    await ctx.http().post('/api/v1/auth/login').send({ identifier: number, password: 'anything at all here' }).expect(401);
  });
});

describe('USSD selling', () => {
  it("lists produce for sale and shows it in the farmer's listings", async () => {
    const number = await ussdFarmer();
    expect((await dial(number, '1')).text).toContain('Irish potato');
    expect((await dial(number, '1*2')).text).toContain('Grade A');
    expect((await dial(number, '1*2*1')).text).toMatch(/how many kg/i);
    expect((await dial(number, '1*2*1*500')).text).toMatch(/price per kg/i);
    const confirm = await dial(number, '1*2*1*500*45');
    expect(confirm.text).toContain('500kg Irish potato (A) at KES 45/kg');
    const done = await dial(number, '1*2*1*500*45*1');
    expect(done.text).toMatch(/^END Listed!/);

    const { rows } = await ctx.pool.query(
      `SELECT l.crop, l.grade, l.quantity_kg, l.price_per_kg, l.status, l.county, l.sub_county FROM listings l JOIN users u ON u.id = l.seller_id WHERE u.phone = $1`,
      [number],
    );
    expect(rows).toEqual([
      {
        crop: 'Irish potato',
        grade: 'A',
        quantity_kg: '500.000',
        price_per_kg: '45.0000',
        status: 'ACTIVE',
        county: 'Nandi',
        sub_county: 'Aldai',
      },
    ]);
    const mine = await dial(number, '2');
    expect(mine.text).toContain('Irish potato 500kg @45 active');

    const search = await ctx.http().get('/api/v1/listings?crop=Irish%20potato&county=Nandi').expect(200);
    expect(search.body.items.some((i: any) => i.seller.name === 'Jane Cheptoo')).toBe(true);
  });

  it('creates nothing when the farmer cancels, and rejects bad numbers', async () => {
    const number = await ussdFarmer();
    expect((await dial(number, '1*1*1*100*30*2')).text).toMatch(/^END Cancelled/);
    expect((await dial(number, '1*1*1*abc')).text).toMatch(/^END Invalid quantity/);
    expect((await dial(number, '1*1*1*100*0')).text).toMatch(/^END Invalid price/);
    expect((await dial(number, '1*99')).text).toMatch(/^END Invalid crop/);
    const { rows } = await ctx.pool.query(
      `SELECT count(*)::int AS n FROM listings l JOIN users u ON u.id = l.seller_id WHERE u.phone = $1`,
      [number],
    );
    expect(rows[0].n).toBe(0);
  });

  it('keeps every screen within the USSD length limit', async () => {
    const number = await ussdFarmer();
    for (const text of ['', '1', '1*1', '1*1*1', '1*1*1*100', '1*1*1*100*30', '2', '3', '4', '4*2']) {
      const res = await dial(number, text);
      expect(res.text.length).toBeLessThanOrEqual(182);
    }
  });

  it('sends buyers to the app and stops suspended farmers', async () => {
    const buyer = await signUp(ctx, 'BUYER');
    expect((await dial(buyer.user.phone, '')).text).toMatch(/^END Please use the AgriLink app/);
    const number = await ussdFarmer();
    await ctx.pool.query(`UPDATE users SET status = 'SUSPENDED' WHERE phone = $1`, [number]);
    expect((await dial(number, '')).text).toMatch(/^END This account is suspended/);
  });

  it('shows the farmer the orders on their listings', async () => {
    const number = await ussdFarmer();
    await dial(number, '1*5*2*400*60*1');
    const buyer = await signUp(ctx, 'BUYER');
    const { rows } = await ctx.pool.query(`SELECT l.id FROM listings l JOIN users u ON u.id = l.seller_id WHERE u.phone = $1`, [number]);
    const offer = await ctx
      .http()
      .post(`/api/v1/listings/${rows[0].id}/offers`)
      .set(buyer.auth)
      .send({ quantityKg: '100', pricePerKg: '60', deliveryMode: 'COLLECT' })
      .expect(201);
    const farmerId = (await ctx.pool.query(`SELECT id FROM users WHERE phone = $1`, [number])).rows[0].id;
    await ctx.pool.query(`UPDATE offers SET proposed_by = $1 WHERE id = $2`, [farmerId, offer.body.id]);
    // Accept on the farmer's behalf via the buyer, since the farmer has no web login.
    await ctx.http().post(`/api/v1/offers/${offer.body.id}/accept`).set(buyer.auth).expect(200);
    const orders = await dial(number, '3');
    expect(orders.text).toMatch(/Tomatoes 100kg awaiting payment/);
  });
});

describe('market prices', () => {
  it('reports asking prices separately from completed sale prices', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    const buyer = await signUp(ctx, 'BUYER');
    const mk = (price: string) =>
      ctx
        .http()
        .post('/api/v1/listings')
        .set(farmer.auth)
        .send({ crop: 'Tomatoes', grade: 'A', quantityKg: '1000', pricePerKg: price, county: 'Trans Nzoia', subCounty: 'Kiminini' })
        .expect(201);
    const cheap = await mk('70');
    await mk('90');

    let prices = await ctx.http().get('/api/v1/market/prices?crop=Tomatoes&county=Trans%20Nzoia').expect(200);
    expect(prices.body[0]).toMatchObject({
      crop: 'Tomatoes',
      soldAvgPerKg: null,
      sales: 0,
      activeListings: 2,
      lowestAskPerKg: '70.0000',
      highestAskPerKg: '90.0000',
    });

    const offer = await ctx
      .http()
      .post(`/api/v1/listings/${cheap.body.id}/offers`)
      .set(buyer.auth)
      .send({ quantityKg: '200', pricePerKg: '65', deliveryMode: 'COLLECT' })
      .expect(201);
    const accepted = await ctx.http().post(`/api/v1/offers/${offer.body.id}/accept`).set(farmer.auth).expect(200);
    await ctx.pool.query(`UPDATE orders SET status = 'FULFILLED' WHERE id = $1`, [accepted.body.order.id]);
    await ctx.pool.query(`UPDATE deliveries SET accepted_kg = 200 WHERE order_id = $1`, [accepted.body.order.id]);

    prices = await ctx.http().get('/api/v1/market/prices?crop=Tomatoes&county=trans%20nzoia').expect(200);
    expect(prices.body[0]).toMatchObject({ soldAvgPerKg: '65.00', sales: 1, soldKg: '200.000' });
    const none = await ctx.http().get('/api/v1/market/prices?crop=Tomatoes&county=Baringo').expect(200);
    expect(none.body).toEqual([]);
    await ctx.http().get('/api/v1/market/prices?crop=Gold').expect(400);
  });
});
