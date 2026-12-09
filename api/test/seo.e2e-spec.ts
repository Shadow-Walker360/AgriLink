import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { loadEnv } from '../src/config/env';
import { signUp, startApp, TestContext } from './helpers';

const SITE = 'https://example.test';
let ctx: TestContext;

beforeAll(async () => {
  // The tests use the real index.html, robots.txt and sitemap.xml from the web app, so a change to their format that breaks the server shows up here.
  const dist = mkdtempSync(join(tmpdir(), 'agrilink-client-'));
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'assets', 'app-abc123.js'), 'console.log("hi")');
  copyFileSync(join(__dirname, '..', '..', 'client', 'index.html'), join(dist, 'index.html'));
  copyFileSync(join(__dirname, '..', '..', 'client', 'public', 'robots.txt'), join(dist, 'robots.txt'));
  copyFileSync(join(__dirname, '..', '..', 'client', 'public', 'sitemap.xml'), join(dist, 'sitemap.xml'));
  ctx = await startApp({}, { dist, siteUrl: SITE });
});
afterAll(async () => {
  await ctx.close();
});

const listingBody = { crop: 'Irish potato', grade: 'A', quantityKg: '2000', pricePerKg: '48.50', county: 'Nandi', subCounty: 'Chesumei' };
const metaContent = (html: string, attr: string, name: string) => html.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`))?.[1];

describe('robots.txt and sitemaps', () => {
  it('serves robots.txt with the real address, the private paths blocked and both sitemaps listed', async () => {
    const res = await ctx.http().get('/robots.txt').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.text).toContain(`Sitemap: ${SITE}/sitemap.xml`);
    expect(res.text).toContain(`Sitemap: ${SITE}/sitemap-listings.xml`);
    expect(res.text).not.toContain('agrilink.co.ke');
    for (const path of ['/admin', '/my/', '/orders', '/sell', '/signin', '/api/']) expect(res.text).toContain(`Disallow: ${path}`);
    expect(res.text).toContain('Allow: /');
  });

  it('serves sitemap.xml with the public pages at the real address', async () => {
    const res = await ctx.http().get('/sitemap.xml').expect(200);
    expect(res.headers['content-type']).toMatch(/application\/xml/);
    expect(res.text).toContain(`<loc>${SITE}/</loc>`);
    expect(res.text).toContain(`<loc>${SITE}/market</loc>`);
    expect(res.text).not.toContain('agrilink.co.ke');
  });

  it('lists only listings that are for sale in the listings sitemap', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    const open = await ctx.http().post('/api/v1/listings').set(farmer.auth).send(listingBody).expect(201);
    const withdrawn = await ctx.http().post('/api/v1/listings').set(farmer.auth).send(listingBody).expect(201);
    const paused = await ctx.http().post('/api/v1/listings').set(farmer.auth).send(listingBody).expect(201);
    const soldOut = await ctx.http().post('/api/v1/listings').set(farmer.auth).send(listingBody).expect(201);
    await ctx.http().post(`/api/v1/listings/${withdrawn.body.id}/withdraw`).set(farmer.auth).expect(200);
    await ctx.http().post(`/api/v1/listings/${paused.body.id}/pause`).set(farmer.auth).expect(200);
    await ctx.pool.query(`UPDATE listings SET sold_kg = quantity_kg WHERE id = $1`, [soldOut.body.id]);

    const res = await ctx.http().get('/sitemap-listings.xml').expect(200);
    expect(res.headers['content-type']).toMatch(/application\/xml/);
    expect(res.text).toContain(`<loc>${SITE}/listings/${open.body.id}</loc>`);
    expect(res.text).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}T/);
    for (const hidden of [withdrawn, paused, soldOut]) expect(res.text).not.toContain(hidden.body.id);
  });
});

describe('page addresses', () => {
  it('answers real pages with 200 and unknown addresses with a real 404', async () => {
    for (const path of ['/', '/market', '/join', '/signin', '/market/']) await ctx.http().get(path).expect(200);
    await ctx.http().get('/nope').expect(404);
    await ctx.http().get('/listings/not-a-uuid').expect(404);
    await ctx.http().get('/listings/00000000-0000-0000-0000-000000000000').expect(404);
    const res = await ctx.http().get('/definitely/not/a/page').expect(404);
    expect(res.text).toContain('<div id="root">');
  });

  it('keeps the API answering in JSON, not with the web page', async () => {
    const res = await ctx.http().get('/api/v1/nope').expect(404);
    expect(res.body.statusCode).toBe(404);
    expect(res.headers['content-type']).toMatch(/json/);
  });

  it('marks private pages as not for search results', async () => {
    for (const path of [
      '/admin',
      '/admin/refunds',
      '/my/orders',
      '/my/listings',
      '/my/offers',
      '/sell',
      '/signin',
      '/orders/00000000-0000-0000-0000-000000000000',
    ]) {
      const res = await ctx.http().get(path).expect(200);
      expect(res.headers['x-robots-tag']).toMatch(/noindex/);
    }
    for (const path of ['/', '/market', '/join']) {
      const res = await ctx.http().get(path).expect(200);
      expect(res.headers['x-robots-tag']).toBeUndefined();
    }
  });

  it('puts the real address in the home page tags and keeps the page out of the browser cache', async () => {
    const res = await ctx.http().get('/').expect(200);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.text).toContain(`<link rel="canonical" href="${SITE}/" />`);
    expect(metaContent(res.text, 'property', 'og:url')).toBe(`${SITE}/`);
    expect(metaContent(res.text, 'property', 'og:image')).toBe(`${SITE}/og-image.png`);
    expect(res.text).toContain(`"url": "${SITE}/"`);
    expect(res.text).not.toContain('agrilink.co.ke');
  });

  it('serves built assets with a long cache lifetime', async () => {
    const res = await ctx.http().get('/assets/app-abc123.js').expect(200);
    expect(res.headers['cache-control']).toMatch(/max-age=31536000/);
    expect(res.headers['cache-control']).toMatch(/immutable/);
  });
});

describe('listing pages for search and sharing', () => {
  it('gives each listing its own title, description, canonical address and share tags', async () => {
    const farmer = await signUp(ctx, 'FARMER', 'Peter Kiprop');
    const l = await ctx.http().post('/api/v1/listings').set(farmer.auth).send(listingBody).expect(201);
    const res = await ctx.http().get(`/listings/${l.body.id}`).expect(200);
    expect(res.headers['x-robots-tag']).toBeUndefined();
    const title = 'Irish potato, grade A: KES 48.5 per kg in Chesumei, Nandi | AgriLink';
    expect(res.text).toContain(`<title>${title}</title>`);
    expect(metaContent(res.text, 'property', 'og:title')).toBe(title);
    expect(metaContent(res.text, 'name', 'twitter:title')).toBe(title);
    expect(metaContent(res.text, 'name', 'description')).toContain(
      '2,000 kg of irish potato (grade A) for sale in Chesumei, Nandi. Asking KES 48.5 per kg.',
    );
    expect(res.text).toContain(`<link rel="canonical" href="${SITE}/listings/${l.body.id}" />`);
    expect(metaContent(res.text, 'property', 'og:url')).toBe(`${SITE}/listings/${l.body.id}`);
    expect(res.text).not.toContain(farmer.phone.replace(/^0/, '+254'));
    expect(res.text).not.toContain('Peter Kiprop');
  });

  it('escapes anything a seller typed, so it cannot break out of a tag', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    const hostile = await ctx
      .http()
      .post('/api/v1/listings')
      .set(farmer.auth)
      .send({ ...listingBody, subCounty: 'Aldai "><script>alert(1)</script>' })
      .expect(201);
    const res = await ctx.http().get(`/listings/${hostile.body.id}`).expect(200);
    expect(res.text).not.toContain('<script>alert(1)');
    expect(res.text).not.toContain('"><script>');
    expect(res.text).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

    const dollars = await ctx
      .http()
      .post('/api/v1/listings')
      .set(farmer.auth)
      .send({ ...listingBody, subCounty: 'Test $& $1 area' })
      .expect(201);
    const page = await ctx.http().get(`/listings/${dollars.body.id}`).expect(200);
    expect(page.text).toContain('Test $&amp; $1 area');
  });

  it('keeps listings that are not for sale out of search results, and unknown ones as 404', async () => {
    const farmer = await signUp(ctx, 'FARMER');
    const l = await ctx.http().post('/api/v1/listings').set(farmer.auth).send(listingBody).expect(201);
    await ctx.http().post(`/api/v1/listings/${l.body.id}/pause`).set(farmer.auth).expect(200);
    const res = await ctx.http().get(`/listings/${l.body.id}`).expect(200);
    expect(res.headers['x-robots-tag']).toMatch(/noindex/);
    expect(res.text).toContain('<title>AgriLink | Direct farm produce marketplace in Kenya</title>');
  });
});

describe('a staging site', () => {
  it('tells every crawler to stay away and offers no sitemaps', async () => {
    const dist = mkdtempSync(join(tmpdir(), 'agrilink-stage-'));
    copyFileSync(join(__dirname, '..', '..', 'client', 'index.html'), join(dist, 'index.html'));
    copyFileSync(join(__dirname, '..', '..', 'client', 'public', 'robots.txt'), join(dist, 'robots.txt'));
    copyFileSync(join(__dirname, '..', '..', 'client', 'public', 'sitemap.xml'), join(dist, 'sitemap.xml'));
    const stage = await startApp({}, { dist, siteUrl: 'https://stage.example.test', indexable: false });
    try {
      const robots = await stage.http().get('/robots.txt').expect(200);
      expect(robots.text).toContain('Disallow: /');
      expect(robots.text).not.toContain('Sitemap:');
      expect(robots.text).not.toContain('Allow: /');
      await stage.http().get('/sitemap.xml').expect(404);
      await stage.http().get('/sitemap-listings.xml').expect(404);
      for (const path of ['/', '/market', '/join', '/robots.txt']) {
        const res = await stage.http().get(path);
        expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
      }
    } finally {
      await stage.close();
    }
  });
});

describe('site address setting', () => {
  const base = { DATABASE_URL: 'postgresql://x/y', JWT_SECRET: 'a'.repeat(40) };

  it('defaults to the placeholder in development and strips a trailing slash', () => {
    expect(loadEnv({ ...base, NODE_ENV: 'development' } as NodeJS.ProcessEnv).siteUrl).toBe('https://agrilink.co.ke');
    expect(loadEnv({ ...base, NODE_ENV: 'development', SITE_URL: 'https://shamba.co.ke/' } as NodeJS.ProcessEnv).siteUrl).toBe(
      'https://shamba.co.ke',
    );
  });

  it('rejects an address that is not just a web address', () => {
    expect(() => loadEnv({ ...base, SITE_URL: 'shamba.co.ke' } as NodeJS.ProcessEnv)).toThrow(/SITE_URL/);
    expect(() => loadEnv({ ...base, SITE_URL: 'https://shamba.co.ke/path' } as NodeJS.ProcessEnv)).toThrow(/SITE_URL/);
  });

  it('is required in production, so a live site never tells Google the placeholder address', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      MPESA_ENV: 'production',
      MPESA_CONSUMER_KEY: 'k',
      MPESA_CONSUMER_SECRET: 's',
      MPESA_SHORTCODE: '1',
      MPESA_TILL: '2',
      MPESA_PASSKEY: 'p',
      MPESA_CALLBACK_BASE_URL: 'https://x.test',
      MPESA_CALLBACK_SECRET: 'c'.repeat(30),
    };
    expect(() => loadEnv(prod as NodeJS.ProcessEnv)).toThrow(/SITE_URL is required in production/);
    expect(() => loadEnv({ ...prod, SITE_URL: 'http://shamba.co.ke' } as NodeJS.ProcessEnv)).toThrow(/https/);
    expect(loadEnv({ ...prod, SITE_URL: 'https://shamba.co.ke' } as NodeJS.ProcessEnv).siteUrl).toBe('https://shamba.co.ke');
  });
});
