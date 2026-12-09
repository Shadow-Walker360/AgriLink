import { Link } from 'react-router-dom';
import { CropSwatch, Empty, ErrorNotice, ListingPill, Loading } from '../components/ui';
import { post } from '../lib/api';
import { useAction, useQuery, useToast } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { kg, price } from '../lib/format';
import type { Listing, OfferRow } from '../lib/types';
import { useAuth } from '../lib/auth';
import { usePageMeta } from '../lib/seo';

export function MyListings() {
  usePageMeta({ title: 'My produce | AgriLink', noindex: true });
  const { t } = useT();
  const { user } = useAuth();
  const toast = useToast();
  const listings = useQuery<Listing[]>('/listings/mine');
  const offers = useQuery<OfferRow[]>('/offers');
  const move = useAction(async (id: string, action: 'pause' | 'resume') => {
    await post(`/listings/${id}/${action}`);
    toast(action === 'pause' ? 'Listing paused' : 'Listing is for sale again');
    listings.reload();
  });

  const waiting = offers.data?.filter((o) => o.status === 'PENDING' && o.proposedBy !== user?.id).length ?? 0;

  return (
    <div className="stack">
      <div className="row-between">
        <div className="page-head" style={{ marginBottom: 0 }}>
          <h1 style={{ fontSize: '2.4rem' }}>{t('nav.listings')}</h1>
        </div>
        <Link className="btn" to="/sell">
          {t('nav.sell')}
        </Link>
      </div>

      {waiting > 0 && (
        <div className="notice notice-wait row-between" role="status">
          <span>
            <b>{waiting}</b> {waiting === 1 ? 'buyer is' : 'buyers are'} waiting for your reply.
          </span>
          <Link className="btn btn-sm btn-maize" to="/my/offers">
            Reply to offers
          </Link>
        </div>
      )}

      <ErrorNotice error={move.error} />
      {listings.loading && !listings.data && <Loading />}
      {listings.error && <ErrorNotice error={listings.error} onRetry={listings.reload} />}
      {listings.data?.length === 0 && (
        <Empty
          title="You have nothing listed yet"
          body="List your first produce and buyers in Uasin Gishu and Nandi can send you offers."
          action={{ to: '/sell', label: t('nav.sell') }}
        />
      )}
      {listings.data && listings.data.length > 0 && (
        <ul className="ledger">
          {listings.data.map((l) => (
            <li key={l.id} className="ledger-row" style={{ gridTemplateColumns: '52px minmax(0,1fr) auto' }}>
              <CropSwatch crop={l.crop} />
              <div className="ledger-main stack-sm">
                <Link to={`/listings/${l.id}`} className="ledger-title" style={{ color: 'inherit' }}>
                  {l.crop}, grade {l.grade}
                </Link>
                <div className="ledger-sub">
                  {kg(l.availableKg)} left of {kg(l.quantityKg)}. {Number(l.reservedKg) > 0 && `${kg(l.reservedKg)} held for orders. `}
                  {Number(l.soldKg) > 0 && `${kg(l.soldKg)} sold.`}
                </div>
                <div className="row">
                  <ListingPill status={l.status} />
                  <Link to={`/listings/${l.id}`} className="small">
                    Edit price or quantity
                  </Link>
                  {l.status === 'ACTIVE' && (
                    <button className="btn-link small" disabled={move.busy} onClick={() => void move.run(l.id, 'pause')}>
                      Pause
                    </button>
                  )}
                  {l.status === 'PAUSED' && (
                    <button className="btn-link small" disabled={move.busy} onClick={() => void move.run(l.id, 'resume')}>
                      Put back on sale
                    </button>
                  )}
                </div>
              </div>
              <div className="ledger-price">
                <div className="price-big">
                  {price(l.pricePerKg)}
                  <small>KES {t('listing.perKg')}</small>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
