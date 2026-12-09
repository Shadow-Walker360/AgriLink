import { Link, useSearchParams } from 'react-router-dom';
import { PriceBoard } from '../components/PriceBoard';
import { CropSwatch, Empty, ErrorNotice, Field, Loading, VerifiedMark } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useQuery } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { kg, price } from '../lib/format';
import { usePageMeta } from '../lib/seo';
import type { Catalog, Listing, ListingPage } from '../lib/types';

const PAGE = 12;

export function ListingRow({ listing }: { listing: Listing }) {
  const { t } = useT();
  return (
    <li>
      <Link className="ledger-row" to={`/listings/${listing.id}`}>
        <CropSwatch crop={listing.crop} />
        <div className="ledger-main">
          <div className="ledger-title">
            {listing.crop}, grade {listing.grade}
          </div>
          <div className="ledger-sub">
            {kg(listing.availableKg)} {t('listing.available')} in {listing.subCounty}, {listing.county}
          </div>
          <div className="ledger-sub">
            {listing.seller?.name} {listing.seller?.verified && <VerifiedMark />}
          </div>
        </div>
        <div className="ledger-price">
          <div className="price-big">
            {price(listing.pricePerKg)}
            <small>KES {t('listing.perKg')}</small>
          </div>
        </div>
      </Link>
    </li>
  );
}

export function Market() {
  const { t } = useT();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const catalog = useQuery<Catalog>('/meta');

  const crop = params.get('crop') ?? '';
  const county = params.get('county') ?? '';
  const maxPrice = params.get('maxPrice') ?? '';
  const sort = params.get('sort') ?? 'newest';
  const offset = Number(params.get('offset') ?? 0);

  const query = new URLSearchParams();
  if (crop) query.set('crop', crop);
  if (county) query.set('county', county);
  if (/^\d+(\.\d{1,2})?$/.test(maxPrice)) query.set('maxPrice', maxPrice);
  if (sort !== 'newest') query.set('sort', sort);
  query.set('limit', String(PAGE));
  query.set('offset', String(offset));
  const listings = useQuery<ListingPage>(`/listings?${query.toString()}`);

  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('offset');
    setParams(next, { replace: true });
  };
  const page = (to: number) => {
    const next = new URLSearchParams(params);
    if (to > 0) next.set('offset', String(to));
    else next.delete('offset');
    setParams(next);
  };
  const filtered = !!(crop || county || maxPrice);

  const place = county || 'Uasin Gishu and Nandi';
  usePageMeta({
    title: crop
      ? `${crop} for sale in ${place} | AgriLink Market`
      : county
        ? `Farm produce for sale in ${county} | AgriLink Market`
        : 'Buy farm produce in Uasin Gishu and Nandi | AgriLink Market',
    description: crop
      ? `Browse ${crop.toLowerCase()} for sale in ${place}. Compare asking prices with what it really sold for this month, make an offer and pay with M-Pesa Buy Goods.`
      : `Browse farm produce for sale in ${place}. See sold prices beside asking prices, make offers directly to farmers and pay with M-Pesa Buy Goods.`,
    path: '/market',
  });

  return (
    <div className="stack" style={{ gap: 0 }}>
      <section className="hero">
        <div className="hero-copy">
          <h1>{t('hero.title')}</h1>
          <p>{t('hero.body')}</p>
          <div className="row">
            <a className="btn btn-maize" href="#produce">
              {t('hero.browse')}
            </a>
            {(!user || user.role === 'FARMER') && (
              <Link className="btn btn-quiet" to={user ? '/sell' : '/join'}>
                {t('hero.sell')}
              </Link>
            )}
          </div>
        </div>
        <PriceBoard />
      </section>

      <section id="produce" className="stack" style={{ scrollMarginTop: 16 }}>
        <h2>{t('market.title')}</h2>
        <div className="filters" role="search">
          <Field label={t('filter.crop')}>
            {(id) => (
              <select id={id} className="select" value={crop} onChange={(e) => update('crop', e.target.value)}>
                <option value="">{t('filter.all')}</option>
                {catalog.data?.crops.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t('filter.county')}>
            {(id) => (
              <select id={id} className="select" value={county} onChange={(e) => update('county', e.target.value)}>
                <option value="">{t('filter.all')}</option>
                {catalog.data?.counties.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t('filter.maxPrice')}>
            {(id) => (
              <input
                id={id}
                className="input"
                inputMode="decimal"
                placeholder="e.g. 60"
                value={maxPrice}
                onChange={(e) => update('maxPrice', e.target.value.replace(/[^\d.]/g, ''))}
              />
            )}
          </Field>
          <Field label={t('filter.sort')}>
            {(id) => (
              <select
                id={id}
                className="select"
                value={sort}
                onChange={(e) => update('sort', e.target.value === 'newest' ? '' : e.target.value)}
              >
                <option value="newest">{t('sort.newest')}</option>
                <option value="price_asc">{t('sort.priceAsc')}</option>
                <option value="price_desc">{t('sort.priceDesc')}</option>
              </select>
            )}
          </Field>
          {filtered && (
            <button className="btn btn-quiet" type="button" onClick={() => setParams({}, { replace: true })}>
              {t('listing.clear')}
            </button>
          )}
        </div>

        <div aria-live="polite">
          {listings.loading && !listings.data && <Loading />}
          {listings.error && <ErrorNotice error={listings.error} onRetry={listings.reload} />}
          {listings.data && listings.data.items.length === 0 && (
            <Empty
              title={t('listing.none')}
              body={
                filtered
                  ? 'Try a different crop or county, or raise the price limit.'
                  : 'Farmers are listing produce all the time. Check back soon.'
              }
              action={filtered ? undefined : user?.role === 'FARMER' ? { to: '/sell', label: t('hero.sell') } : undefined}
            />
          )}
          {listings.data && listings.data.items.length > 0 && (
            <>
              <ul className="ledger">
                {listings.data.items.map((l) => (
                  <ListingRow key={l.id} listing={l} />
                ))}
              </ul>
              {listings.data.total > PAGE && (
                <div className="pager">
                  <button
                    className="btn btn-quiet btn-sm"
                    type="button"
                    disabled={offset === 0}
                    onClick={() => page(Math.max(0, offset - PAGE))}
                  >
                    Previous
                  </button>
                  <span className="muted small">
                    {offset + 1} to {Math.min(offset + PAGE, listings.data.total)} of {listings.data.total}
                  </span>
                  <button
                    className="btn btn-quiet btn-sm"
                    type="button"
                    disabled={offset + PAGE >= listings.data.total}
                    onClick={() => page(offset + PAGE)}
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
