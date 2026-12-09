import { signUp, startApp, TestContext } from './helpers';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});

describe('auth', () => {
  it('registers, normalises the phone number and returns tokens without secrets', async () => {
    const res = await ctx
      .http()
      .post('/api/v1/auth/register')
      .send({ fullName: 'Jane Chebet', phone: '0722 111 222', password: 'a long enough password', role: 'FARMER' });
    expect(res.status).toBe(201);
    expect(res.body.user.phone).toBe('+254722111222');
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
  });

  it('rejects a duplicate phone, a bad phone, a weak password and an admin signup', async () => {
    const dup = await ctx
      .http()
      .post('/api/v1/auth/register')
      .send({ fullName: 'Other Person', phone: '+254722111222', password: 'a long enough password', role: 'BUYER' });
    expect(dup.status).toBe(409);
    const bad = await ctx
      .http()
      .post('/api/v1/auth/register')
      .send({ fullName: 'Bad Phone', phone: '12345', password: 'a long enough password', role: 'BUYER' });
    expect(bad.status).toBe(400);
    const weak = await ctx
      .http()
      .post('/api/v1/auth/register')
      .send({ fullName: 'Weak Pass', phone: '0733000111', password: 'short', role: 'BUYER' });
    expect(weak.status).toBe(400);
    const admin = await ctx
      .http()
      .post('/api/v1/auth/register')
      .send({ fullName: 'Sneaky Admin', phone: '0733000222', password: 'a long enough password', role: 'ADMIN' });
    expect(admin.status).toBe(400);
  });

  it('rejects unknown fields instead of ignoring them', async () => {
    const res = await ctx.http().post('/api/v1/auth/register').send({
      fullName: 'Mass Assign',
      phone: '0733000333',
      password: 'a long enough password',
      role: 'BUYER',
      status: 'ACTIVE',
      verification: 'VERIFIED',
    });
    expect(res.status).toBe(400);
  });

  it('logs in by phone or email and gives the same error for wrong password and unknown user', async () => {
    await ctx.http().post('/api/v1/auth/register').send({
      fullName: 'Email User',
      phone: '0744000111',
      email: 'Email.User@example.com',
      password: 'a long enough password',
      role: 'BUYER',
    });
    const byPhone = await ctx.http().post('/api/v1/auth/login').send({ identifier: '0744 000 111', password: 'a long enough password' });
    expect(byPhone.status).toBe(200);
    const byEmail = await ctx
      .http()
      .post('/api/v1/auth/login')
      .send({ identifier: 'email.user@EXAMPLE.com', password: 'a long enough password' });
    expect(byEmail.status).toBe(200);
    const wrong = await ctx.http().post('/api/v1/auth/login').send({ identifier: '0744000111', password: 'not the password' });
    const unknown = await ctx.http().post('/api/v1/auth/login').send({ identifier: '0799999999', password: 'not the password' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it('locks the account after repeated failures', async () => {
    await ctx
      .http()
      .post('/api/v1/auth/register')
      .send({ fullName: 'Lock Me', phone: '0755000111', password: 'a long enough password', role: 'BUYER' });
    for (let i = 0; i < 5; i++) {
      await ctx.http().post('/api/v1/auth/login').send({ identifier: '0755000111', password: 'wrong password!' });
    }
    const res = await ctx.http().post('/api/v1/auth/login').send({ identifier: '0755000111', password: 'a long enough password' });
    expect(res.status).toBe(403);
  });

  it('rotates refresh tokens and revokes the whole family when an old one is replayed', async () => {
    const u = await signUp(ctx, 'BUYER');
    const first = await ctx.http().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken });
    expect(first.status).toBe(200);
    expect(first.body.refreshToken).not.toBe(u.refreshToken);

    const replay = await ctx.http().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken });
    expect(replay.status).toBe(401);

    const afterReplay = await ctx.http().post('/api/v1/auth/refresh').send({ refreshToken: first.body.refreshToken });
    expect(afterReplay.status).toBe(401);
  });

  it('logout revokes the session', async () => {
    const u = await signUp(ctx, 'BUYER');
    await ctx.http().post('/api/v1/auth/logout').send({ refreshToken: u.refreshToken }).expect(204);
    await ctx.http().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
  });

  it('requires a token for protected routes and rejects a tampered one', async () => {
    await ctx.http().get('/api/v1/auth/me').expect(401);
    const u = await signUp(ctx, 'BUYER');
    await ctx.http().get('/api/v1/auth/me').set(u.auth).expect(200);
    await ctx.http().get('/api/v1/auth/me').set('Authorization', `Bearer ${u.accessToken}x`).expect(401);
  });

  it('stops a suspended account immediately, even with a valid token', async () => {
    const u = await signUp(ctx, 'BUYER');
    await ctx.pool.query(`UPDATE users SET status = 'SUSPENDED' WHERE id = $1`, [u.user.id]);
    await ctx.http().get('/api/v1/auth/me').set(u.auth).expect(401);
  });

  it('stores refresh tokens hashed, never in plain text', async () => {
    const u = await signUp(ctx, 'BUYER');
    const { rows } = await ctx.pool.query(`SELECT token_hash FROM refresh_tokens WHERE user_id = $1`, [u.user.id]);
    expect(rows[0].token_hash).not.toBe(u.refreshToken);
    expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('listings', () => {
  const body = { crop: 'Irish potato', grade: 'A', quantityKg: '2000', pricePerKg: '48.50', county: 'Nandi', subCounty: 'Chesumei' };

  it('lets a farmer publish and anyone browse, hiding contact details', async () => {
    const farmer = await signUp(ctx, 'FARMER', 'Peter Kiprop');
    const created = await ctx.http().post('/api/v1/listings').set(farmer.auth).send(body);
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('ACTIVE');
    expect(created.body.availableKg).toBe('2000.000');

    const list = await ctx.http().get('/api/v1/listings?crop=Irish%20potato&county=nandi');
    expect(list.status).toBe(200);
    expect(list.body.items.length).toBeGreaterThan(0);
    const item = list.body.items.find((i: any) => i.id === created.body.id);
    expect(item.seller).toEqual({ name: 'Peter Kiprop', verified: false });
    expect(JSON.stringify(item)).not.toContain(farmer.phone.replace(/^0/, '+254'));
  });

  it('blocks buyers from creating listings and farmers from using other farmers listings', async () => {
    const buyer = await signUp(ctx, 'BUYER');
    await ctx.http().post('/api/v1/listings').set(buyer.auth).send(body).expect(403);
    const a = await signUp(ctx, 'FARMER');
    const b = await signUp(ctx, 'FARMER');
    const listing = await ctx.http().post('/api/v1/listings').set(a.auth).send(body).expect(201);
    await ctx.http().post(`/api/v1/listings/${listing.body.id}/withdraw`).set(b.auth).expect(403);
    await ctx.http().patch(`/api/v1/listings/${listing.body.id}`).set(b.auth).send({ version: 1, pricePerKg: '1' }).expect(403);
  });

  it('validates quantity, price and unknown crops', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    await ctx
      .http()
      .post('/api/v1/listings')
      .set(farmer.auth)
      .send({ ...body, quantityKg: '0' })
      .expect(400);
    await ctx
      .http()
      .post('/api/v1/listings')
      .set(farmer.auth)
      .send({ ...body, pricePerKg: '-5' })
      .expect(400);
    await ctx
      .http()
      .post('/api/v1/listings')
      .set(farmer.auth)
      .send({ ...body, crop: 'Gold' })
      .expect(400);
  });

  it('uses the version number to stop two edits overwriting each other', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    const created = await ctx.http().post('/api/v1/listings').set(farmer.auth).send(body).expect(201);
    const ok = await ctx.http().patch(`/api/v1/listings/${created.body.id}`).set(farmer.auth).send({ version: 1, pricePerKg: '50' });
    expect(ok.status).toBe(200);
    expect(ok.body.version).toBe(2);
    expect(ok.body.pricePerKg).toBe('50.0000');
    await ctx.http().patch(`/api/v1/listings/${created.body.id}`).set(farmer.auth).send({ version: 1, pricePerKg: '60' }).expect(409);
  });

  it('refuses to shrink a listing below what is already reserved', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    const created = await ctx.http().post('/api/v1/listings').set(farmer.auth).send(body).expect(201);
    await ctx.pool.query(`UPDATE listings SET reserved_kg = 1500 WHERE id = $1`, [created.body.id]);
    await ctx.http().patch(`/api/v1/listings/${created.body.id}`).set(farmer.auth).send({ version: 1, quantityKg: '1000' }).expect(409);
  });

  it('follows the listing lifecycle and hides paused and exhausted listings from search', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    const created = await ctx
      .http()
      .post('/api/v1/listings')
      .set(farmer.auth)
      .send({ ...body, crop: 'Beans' })
      .expect(201);
    const id = created.body.id;
    await ctx.http().post(`/api/v1/listings/${id}/pause`).set(farmer.auth).expect(200);
    let found = await ctx.http().get('/api/v1/listings?crop=Beans');
    expect(found.body.items.find((i: any) => i.id === id)).toBeUndefined();
    await ctx.http().post(`/api/v1/listings/${id}/resume`).set(farmer.auth).expect(200);
    found = await ctx.http().get('/api/v1/listings?crop=Beans');
    expect(found.body.items.find((i: any) => i.id === id)).toBeDefined();

    await ctx.pool.query(`UPDATE listings SET sold_kg = quantity_kg WHERE id = $1`, [id]);
    found = await ctx.http().get('/api/v1/listings?crop=Beans');
    expect(found.body.items.find((i: any) => i.id === id)).toBeUndefined();

    await ctx.http().post(`/api/v1/listings/${id}/withdraw`).set(farmer.auth).expect(200);
    await ctx.http().post(`/api/v1/listings/${id}/resume`).set(farmer.auth).expect(409);
  });

  it('sorts by price and paginates', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    for (const price of ['30', '10', '20']) {
      await ctx
        .http()
        .post('/api/v1/listings')
        .set(farmer.auth)
        .send({ ...body, crop: 'Cabbage', pricePerKg: price })
        .expect(201);
    }
    const res = await ctx.http().get('/api/v1/listings?crop=Cabbage&sort=price_asc&limit=2');
    expect(res.body.items.map((i: any) => i.pricePerKg)).toEqual(['10.0000', '20.0000']);
    expect(res.body.total).toBe(3);
    const page2 = await ctx.http().get('/api/v1/listings?crop=Cabbage&sort=price_asc&limit=2&offset=2');
    expect(page2.body.items.map((i: any) => i.pricePerKg)).toEqual(['30.0000']);
    await ctx.http().get('/api/v1/listings?limit=1000').expect(400);
  });

  it('records history and audit entries', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    const created = await ctx.http().post('/api/v1/listings').set(farmer.auth).send(body).expect(201);
    await ctx.http().post(`/api/v1/listings/${created.body.id}/pause`).set(farmer.auth).expect(200);
    const { rows } = await ctx.pool.query(`SELECT from_state, to_state FROM status_history WHERE entity_id = $1 ORDER BY id`, [
      created.body.id,
    ]);
    expect(rows).toEqual([
      { from_state: null, to_state: 'ACTIVE' },
      { from_state: 'ACTIVE', to_state: 'PAUSED' },
    ]);
  });
});

describe('platform', () => {
  it('reports health and serves the catalogue', async () => {
    await ctx.http().get('/api/v1/health').expect(200);
    const meta = await ctx.http().get('/api/v1/meta').expect(200);
    expect(meta.body.crops).toContain('Irish potato');
  });

  it('returns one error shape and no stack traces', async () => {
    const res = await ctx.http().get('/api/v1/listings/not-a-uuid');
    expect(res.status).toBe(400);
    expect(res.body.statusCode).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain('at ');
  });

  it('sets security headers', async () => {
    const res = await ctx.http().get('/api/v1/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('rate limiting', () => {
  it('throttles repeated sign-in attempts when enabled', async () => {
    const limited = await startApp({ RATE_LIMIT_DISABLED: 'false' });
    try {
      let last = 0;
      for (let i = 0; i < 12; i++) {
        const res = await limited.http().post('/api/v1/auth/login').send({ identifier: '0700000000', password: 'whatever it is' });
        last = res.status;
      }
      expect(last).toBe(429);
    } finally {
      await limited.close();
    }
  });
});
