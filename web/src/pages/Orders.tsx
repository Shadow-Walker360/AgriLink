import { Link } from 'react-router-dom';
import { CropSwatch, Empty, ErrorNotice, Loading, OrderPill } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useQuery } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { day, kes, kg } from '../lib/format';
import type { Order } from '../lib/types';
import { usePageMeta } from '../lib/seo';

export function Orders() {
  usePageMeta({ title: 'Orders | AgriLink', noindex: true });
  const { t } = useT();
  const { user } = useAuth();
  const orders = useQuery<Order[]>('/orders');
  const farmer = user?.role === 'FARMER';

  return (
    <div className="stack">
      <div className="page-head">
        <h1 style={{ fontSize: '2.4rem' }}>{t('nav.orders')}</h1>
        <p className="muted">{farmer ? 'Deals you have agreed with buyers.' : 'Produce you have agreed to buy.'}</p>
      </div>
      {orders.loading && !orders.data && <Loading />}
      {orders.error && <ErrorNotice error={orders.error} onRetry={orders.reload} />}
      {orders.data?.length === 0 && (
        <Empty
          title="No orders yet"
          body="An order is created when an offer is accepted."
          action={farmer ? { to: '/my/offers', label: 'See offers' } : { to: '/market', label: 'Browse produce' }}
        />
      )}
      {orders.data && orders.data.length > 0 && (
        <ul className="ledger">
          {orders.data.map((o) => (
            <li key={o.id}>
              <Link className="ledger-row" to={`/orders/${o.id}`}>
                <CropSwatch crop={o.cropSnapshot} />
                <div className="ledger-main">
                  <div className="ledger-title">
                    {o.cropSnapshot}, {kg(o.quantityKg)}
                  </div>
                  <div className="ledger-sub">
                    <span className="stencil">{o.orderNumber}</span>, {day(o.createdAt)}
                  </div>
                  <div style={{ marginTop: 4 }}>
                    <OrderPill status={o.status} />
                  </div>
                </div>
                <div className="ledger-price">
                  <div className="price-big" style={{ fontSize: '1.4rem' }}>
                    {kes(farmer ? o.subtotal : o.total)}
                    <small>{farmer ? 'you receive' : 'you pay'}</small>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
