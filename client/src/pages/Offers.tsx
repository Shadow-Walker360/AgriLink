import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CropSwatch, Empty, ErrorNotice, Field, Loading, Pill, UnitInput } from '../components/ui';
import { post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAction, useQuery, useToast } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { kes, kg, price, until, ago } from '../lib/format';
import type { Order, OfferRow } from '../lib/types';
import { usePageMeta } from '../lib/seo';

const goodsValue = (o: OfferRow) => Math.round(Number(o.quantityKg) * Number(o.pricePerKg));

function CounterForm({ offer, onDone }: { offer: OfferRow; onDone: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const [qty, setQty] = useState(String(Number(offer.quantityKg)));
  const [pricePerKg, setPricePerKg] = useState(String(Number(offer.pricePerKg)));
  const send = useAction(async () => {
    await post(`/offers/${offer.id}/counter`, { quantityKg: qty, pricePerKg });
    toast('Counter offer sent');
    onDone();
  });
  const valid = Number(qty) > 0 && Number(pricePerKg) > 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) void send.run();
  };
  return (
    <form className="panel-flat stack" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Quantity">
          {(id) => (
            <UnitInput id={id} unit="kg" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ''))} />
          )}
        </Field>
        <Field label="Price per kg">
          {(id) => (
            <UnitInput
              id={id}
              unit="KES"
              inputMode="decimal"
              value={pricePerKg}
              onChange={(e) => setPricePerKg(e.target.value.replace(/[^\d.]/g, ''))}
            />
          )}
        </Field>
      </div>
      <ErrorNotice error={send.error} />
      <div className="row">
        <button className="btn btn-sm" type="submit" disabled={send.busy || !valid}>
          Send counter offer
        </button>
        <button className="btn btn-quiet btn-sm" type="button" onClick={onDone}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}

function OfferCard({ offer, mineId, role, reload }: { offer: OfferRow; mineId: string; role: string; reload: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const [countering, setCountering] = useState(false);
  const theirName = role === 'FARMER' ? offer.buyerName : offer.sellerName;
  const madeByMe = offer.proposedBy === mineId;
  const open = offer.status === 'PENDING' && new Date(offer.expiresAt) > new Date();

  const accept = useAction(async () => {
    const res = await post<{ order: Order }>(`/offers/${offer.id}/accept`);
    toast('Offer accepted. An order has been created.');
    navigate(`/orders/${res.order.id}`);
  });
  const act = useAction(async (action: 'reject' | 'withdraw') => {
    await post(`/offers/${offer.id}/${action}`);
    toast(action === 'reject' ? 'Offer declined' : 'Offer withdrawn');
    reload();
  });

  const statusPill =
    offer.status === 'PENDING' ? (
      <Pill tone="wait">{open ? until(offer.expiresAt) : 'Expired'}</Pill>
    ) : offer.status === 'ACCEPTED' ? (
      <Pill tone="ok">Accepted</Pill>
    ) : (
      <Pill tone="quiet">
        {
          { REJECTED: 'Declined', COUNTERED: 'Countered', WITHDRAWN: 'Withdrawn', EXPIRED: 'Expired' }[
            offer.status as 'REJECTED' | 'COUNTERED' | 'WITHDRAWN' | 'EXPIRED'
          ]
        }
      </Pill>
    );

  return (
    <li className="ledger-row" style={{ gridTemplateColumns: '52px minmax(0,1fr)', alignItems: 'start' }}>
      <CropSwatch crop={offer.crop} />
      <div className="stack-sm" style={{ minWidth: 0 }}>
        <div className="row-between">
          <Link to={`/listings/${offer.listingId}`} className="ledger-title" style={{ color: 'inherit' }}>
            {offer.crop}, grade {offer.grade}
          </Link>
          {statusPill}
        </div>
        <div className="ledger-sub">
          {madeByMe ? 'Your offer to' : 'Offer from'} {theirName}, {ago(offer.createdAt)}
        </div>
        <div className="row" style={{ gap: 20 }}>
          <span className="price-big" style={{ fontSize: '1.5rem' }}>
            {price(offer.pricePerKg)}
            <small>KES per kg (asking {price(offer.askingPricePerKg)})</small>
          </span>
          <span className="price-big" style={{ fontSize: '1.5rem' }}>
            {Number(offer.quantityKg).toLocaleString('en-KE')}
            <small>kg, worth {kes(goodsValue(offer))}</small>
          </span>
        </div>
        <div className="ledger-sub">
          {offer.deliveryMode === 'COLLECT' ? 'Buyer collects' : `Deliver to ${offer.deliveryLocation ?? 'buyer'}`}
          {offer.note && <> · “{offer.note}”</>}
        </div>
        {open && !madeByMe && !countering && (
          <div className="row" style={{ marginTop: 6 }}>
            <button
              className="btn btn-sm"
              disabled={accept.busy}
              onClick={() => {
                if (
                  role !== 'FARMER' ||
                  window.confirm(
                    `Accept ${kg(offer.quantityKg)} at KES ${price(offer.pricePerKg)} per kg? The stock is held for this buyer.`,
                  )
                )
                  void accept.run();
              }}
            >
              {t('common.accept')}
            </button>
            <button className="btn btn-quiet btn-sm" onClick={() => setCountering(true)}>
              {t('common.counter')}
            </button>
            <button className="btn btn-danger btn-sm" disabled={act.busy} onClick={() => void act.run('reject')}>
              {t('common.reject')}
            </button>
          </div>
        )}
        {open && madeByMe && (
          <div className="row" style={{ marginTop: 6 }}>
            <span className="muted small">Waiting for {theirName} to reply.</span>
            <button className="btn btn-quiet btn-sm" disabled={act.busy} onClick={() => void act.run('withdraw')}>
              {t('common.withdraw')}
            </button>
          </div>
        )}
        {countering && (
          <CounterForm
            offer={offer}
            onDone={() => {
              setCountering(false);
              reload();
            }}
          />
        )}
        <ErrorNotice error={accept.error ?? act.error} />
      </div>
    </li>
  );
}

export function Offers() {
  usePageMeta({ title: 'Offers | AgriLink', noindex: true });
  const { t } = useT();
  const { user } = useAuth();
  const offers = useQuery<OfferRow[]>('/offers');
  if (!user) return null;

  const now = new Date();
  const live = (o: OfferRow) => o.status === 'PENDING' && new Date(o.expiresAt) > now;
  const needsReply = offers.data?.filter((o) => live(o) && o.proposedBy !== user.id) ?? [];
  const waiting = offers.data?.filter((o) => live(o) && o.proposedBy === user.id) ?? [];
  const earlier = offers.data?.filter((o) => !live(o)) ?? [];

  return (
    <div className="stack">
      <div className="page-head">
        <h1 style={{ fontSize: '2.4rem' }}>{t('nav.offers')}</h1>
        <p className="muted">
          {user.role === 'FARMER' ? 'Offers from buyers on your produce.' : 'Offers you have made, and replies from sellers.'}
        </p>
      </div>
      {offers.loading && !offers.data && <Loading />}
      {offers.error && <ErrorNotice error={offers.error} onRetry={offers.reload} />}
      {offers.data?.length === 0 && (
        <Empty
          title="No offers yet"
          body={
            user.role === 'FARMER'
              ? 'When a buyer makes an offer on your produce, it will show up here.'
              : 'Find produce you like and make an offer. Sellers usually reply within a day.'
          }
          action={user.role === 'FARMER' ? { to: '/my/listings', label: 'See my produce' } : { to: '/market', label: 'Browse produce' }}
        />
      )}
      {needsReply.length > 0 && (
        <section className="stack-sm">
          <h2>Waiting for your reply</h2>
          <ul className="ledger">
            {needsReply.map((o) => (
              <OfferCard key={o.id} offer={o} mineId={user.id} role={user.role} reload={offers.reload} />
            ))}
          </ul>
        </section>
      )}
      {waiting.length > 0 && (
        <section className="stack-sm">
          <h2>Waiting for the other side</h2>
          <ul className="ledger">
            {waiting.map((o) => (
              <OfferCard key={o.id} offer={o} mineId={user.id} role={user.role} reload={offers.reload} />
            ))}
          </ul>
        </section>
      )}
      {earlier.length > 0 && (
        <section className="stack-sm">
          <h2>Earlier offers</h2>
          <ul className="ledger">
            {earlier.map((o) => (
              <OfferCard key={o.id} offer={o} mineId={user.id} role={user.role} reload={offers.reload} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
