import { Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { and, desc, eq, sql } from 'drizzle-orm';
import * as express from 'express';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { Database } from '../db/db.module';
import { listings } from '../db/schema';

/** The address written in the web app's index.html, robots.txt and sitemap.xml. It is swapped for SITE_URL when they are served. */
export const PLACEHOLDER_SITE = 'https://agrilink.co.ke';

export interface WebOptions {
  /** Folder holding the built web app. */
  dist: string;
  /** Public address of the site, for example https://agrilink.co.ke, with no trailing slash. */
  siteUrl: string;
  /** False for a staging site: search engines are told to stay away from every page. Defaults to true. */
  indexable?: boolean;
}

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

/**
 * Pages the web app knows. Anything else gets a real 404 status, so search engines do not treat every
 * mistyped address as a page. Keep this in step with client/src/App.tsx.
 */
const KNOWN_PAGES: RegExp[] = [
  /^\/$/,
  /^\/market$/,
  /^\/join$/,
  /^\/signin$/,
  new RegExp(`^/listings/${UUID}$`),
  /^\/sell$/,
  /^\/my\/(listings|offers|orders)$/,
  new RegExp(`^/orders/${UUID}$`),
  /^\/admin(\/[a-z-]+)?$/,
];

/** Pages that belong to a signed-in person. They are kept out of search results even if someone links to them. */
const PRIVATE_PAGES: RegExp[] = [/^\/signin$/, /^\/sell$/, /^\/my\//, /^\/orders\//, /^\/admin/];

const LISTING_PAGE = new RegExp(`^/listings/(${UUID})$`);
const SITEMAP_LIMIT = 5000;

export const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const price = (value: string): string => new Intl.NumberFormat('en-KE', { maximumFractionDigits: 2 }).format(Number(value));
const kilos = (value: string): string => new Intl.NumberFormat('en-KE', { maximumFractionDigits: 3 }).format(Number(value));

/** Replaces the content of the tags that decide how a page looks in search results and in shared links. */
export function injectPageMeta(html: string, meta: { title: string; description: string; url: string }): string {
  const t = escapeHtml(meta.title);
  const d = escapeHtml(meta.description);
  const u = escapeHtml(meta.url);
  const set = (re: RegExp, value: string) => (source: string) =>
    source.replace(re, (_m, open: string, close: string) => `${open}${value}${close}`);
  return [
    (s: string) => s.replace(/<title>[^<]*<\/title>/, () => `<title>${t}</title>`),
    set(/(<meta name="description" content=")[^"]*(")/, d),
    set(/(<link rel="canonical" href=")[^"]*(")/, u),
    set(/(<meta property="og:title" content=")[^"]*(")/, t),
    set(/(<meta property="og:description" content=")[^"]*(")/, d),
    set(/(<meta property="og:url" content=")[^"]*(")/, u),
    set(/(<meta name="twitter:title" content=")[^"]*(")/, t),
    set(/(<meta name="twitter:description" content=")[^"]*(")/, d),
  ].reduce((acc, fn) => fn(acc), html);
}

/**
 * Serves the built web app and the files search engines ask for. Must run before the application starts,
 * so these handlers sit ahead of the API's own not-found handling.
 */
export function serveWebApp(app: NestExpressApplication, db: Database, opts: WebOptions): boolean {
  const indexFile = join(opts.dist, 'index.html');
  if (!existsSync(indexFile)) return false;

  const logger = new Logger('Web');
  const site = opts.siteUrl.replace(/\/+$/, '');
  const withSite = (text: string) => text.split(PLACEHOLDER_SITE).join(site);
  const readText = (name: string) => (existsSync(join(opts.dist, name)) ? withSite(readFileSync(join(opts.dist, name), 'utf8')) : null);

  const indexHtml = withSite(readFileSync(indexFile, 'utf8'));
  const indexable = opts.indexable !== false;
  const robots = indexable
    ? (readText('robots.txt') ?? `User-agent: *\nAllow: /\nSitemap: ${site}/sitemap.xml\n`)
    : 'User-agent: *\nDisallow: /\n';
  const sitemap = indexable ? readText('sitemap.xml') : null;

  if (!indexable) {
    app.use((_req: express.Request, res: express.Response, next: express.NextFunction) => {
      res.set('X-Robots-Tag', 'noindex, nofollow');
      next();
    });
  }

  app.use('/robots.txt', (_req: express.Request, res: express.Response) => {
    res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(robots);
  });

  app.use('/sitemap.xml', (_req: express.Request, res: express.Response) => {
    if (!sitemap) return void res.status(404).type('text/plain').send('Not found');
    res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(sitemap);
  });

  // Listings change all the time, so this sitemap is built from the database on each request (and cached for an hour).
  app.use('/sitemap-listings.xml', async (_req: express.Request, res: express.Response) => {
    if (!indexable) return void res.status(404).type('text/plain').send('Not found');
    try {
      const rows = await db
        .select({ id: listings.id, updatedAt: listings.updatedAt })
        .from(listings)
        .where(and(eq(listings.status, 'ACTIVE'), sql`${listings.quantityKg} - ${listings.reservedKg} - ${listings.soldKg} > 0`))
        .orderBy(desc(listings.updatedAt))
        .limit(SITEMAP_LIMIT);
      const urls = rows
        .map(
          (r) =>
            `  <url>\n    <loc>${escapeHtml(`${site}/listings/${r.id}`)}</loc>\n    <lastmod>${r.updatedAt.toISOString()}</lastmod>\n  </url>`,
        )
        .join('\n');
      res
        .type('application/xml')
        .set('Cache-Control', 'public, max-age=3600')
        .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
    } catch (err) {
      logger.error('Could not build the listings sitemap', err instanceof Error ? err.stack : String(err));
      res.status(503).type('text/plain').send('Temporarily unavailable');
    }
  });

  app.use('/assets', express.static(join(opts.dist, 'assets'), { immutable: true, maxAge: '365d', index: false }));
  app.use(express.static(opts.dist, { index: false, maxAge: '1h' }));

  app.use(async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path === '/api' || req.path.startsWith('/api/')) return next();

    const path = req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path;
    res.set('Cache-Control', 'no-cache');
    if (PRIVATE_PAGES.some((re) => re.test(path))) res.set('X-Robots-Tag', 'noindex, nofollow');

    if (!KNOWN_PAGES.some((re) => re.test(path))) return void res.status(404).type('html').send(indexHtml);

    const listingId = LISTING_PAGE.exec(path)?.[1];
    if (!listingId) return void res.type('html').send(indexHtml);

    try {
      const [l] = await db.select().from(listings).where(eq(listings.id, listingId)).limit(1);
      if (!l) return void res.status(404).type('html').send(indexHtml);
      if (l.status !== 'ACTIVE') {
        res.set('X-Robots-Tag', 'noindex');
        return void res.type('html').send(indexHtml);
      }
      const available = String(Number(l.quantityKg) - Number(l.reservedKg) - Number(l.soldKg));
      const where = `${l.subCounty}, ${l.county}`;
      return void res.type('html').send(
        injectPageMeta(indexHtml, {
          title: `${l.crop}, grade ${l.grade}: KES ${price(l.pricePerKg)} per kg in ${where} | AgriLink`,
          description: `${kilos(available)} kg of ${l.crop.toLowerCase()} (grade ${l.grade}) for sale in ${where}. Asking KES ${price(l.pricePerKg)} per kg. Make an offer and pay with M-Pesa.`,
          url: `${site}/listings/${l.id}`,
        }),
      );
    } catch (err) {
      logger.error(`Could not prepare the page for listing ${listingId}`, err instanceof Error ? err.stack : String(err));
      return void res.type('html').send(indexHtml);
    }
  });

  logger.log(`Serving the web app from ${opts.dist} as ${site}`);
  return true;
}
