import { FormEvent, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CropSwatch, ErrorNotice, Field, ListingPill, Loading, UnitInput, VerifiedMark } from '../components/ui';
import { patch, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAction, useQuery, useToast } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { day, kes, kg, price } from '../lib/format';
import { usePageMeta } from '../lib/seo';
import type { Catalog, Listing, Offer } from '../lib/types';

const positive = (v: string) => /^\d+(\.\d{1,3})?$/.test(v) && Number(v) > 0;

function OfferForm({ listing }: { listing: Listing }) {
  const { t } = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const catalog = useQuery<Catalog>('/meta');
  const [quantity, setQuantity] = useState('');
  const [offerPrice, setOfferPrice] = useState(String(Number(listing.pricePerKg)));
  const [mode, setMode] = useState<'COLLECT' | 'DELIVER'>('COLLECT');
  const [place, setPlace] = useState('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);

  const available = Number(listing.availableKg);
  const rate = Number(catalog.data?.platformFeeRate ?? 0.02);
  const goods = positive(quantity) && positive(offerPrice) ? Math.round(Number(quantity) * Number(offerPrice)) : 0;
  const fee = Math.round(goods * rate);

  const problems = {
    quantity: !positive(quantity) ? 'Enter how many kg you want' : Number(quantity) > available ? `Only ${kg(available)} is available` : '',
    price: positive(offerPrice) ? '' : 'Enter the price you will pay per kg',
    place: mode === 'DELIVER' && place.trim().length < 3 ? 'Tell the seller where to deliver' : '',
  };
  const valid = Object.values(problems).every((p) => !p);

  const send = useAction(async () => {
    await post<Offer>(`/listings/${listing.id}/offers`, {
      quantityKg: quantity,
      pricePerKg: offerPrice,
      deliveryMode: mode,
      ...(mode === 'DELIVER' ? { deliveryLocation: place.trim() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    toast(t('offer.sent'));
    navigate('/my/offers');
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (valid) void send.run();
  };

  return (
    <form className="panel stack" onSubmit={submit} noValidate>
      <h2>{t('listing.makeOffer')}</h2>
      <Field label={t('offer.quantity')} error={touched ? problems.quantity : ''}>
        {(id, d) => (
          <UnitInput
            id={id}
            unit="kg"
            inputMode="decimal"
            aria-describedby={d}
            aria-invalid={touched && !!problems.quantity}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value.replace(/[^\d.]/g, ''))}
          />
        )}
      </Field>
      <Field
        label={t('offer.price')}
        hint={`The seller is asking ${price(listing.pricePerKg)} per kg.`}
        error={touched ? problems.price : ''}
      >
        {(id, d) => (
          <UnitInput
            id={id}
            unit="KES"
            inputMode="decimal"
            aria-describedby={d}
            aria-invalid={touched && !!problems.price}
            value={offerPrice}
            onChange={(e) => setOfferPrice(e.target.value.replace(/[^\d.]/g, ''))}
          />
        )}
      </Field>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label" style={{ marginBottom: 8 }}>
          {t('offer.delivery')}
        </legend>
        <div className="choice">
          <label>
            <input type="radio" name="mode" checked={mode === 'COLLECT'} onChange={() => setMode('COLLECT')} />
            {t('offer.collect')}
          </label>
          <label>
            <input type="radio" name="mode" checked={mode === 'DELIVER'} onChange={() => setMode('DELIVER')} />
            {t('offer.deliver')}
          </label>
        </div>
      </fieldset>
      {mode === 'DELIVER' && (
        <Field label={t('offer.location')} error={touched ? problems.place : ''}>
          {(id, d) => (
            <input
              id={id}
              className="input"
              aria-describedby={d}
              aria-invalid={touched && !!problems.place}
              placeholder="Town or stage, like Kapsoya, Eldoret"
              value={place}
              onChange={(e) => setPlace(e.target.value)}
            />
          )}
        </Field>
      )}
      <Field label={t('offer.note')}>
        {(id) => <textarea id={id} className="textarea" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>

      {goods > 0 && (
        <dl className="kv" aria-label="Cost estimate">
          <dt>{t('offer.total')}</dt>
          <dd className="num">{kes(goods)}</dd>
          <dt>AgriLink fee ({Math.round(rate * 100)}%)</dt>
          <dd className="num">{kes(fee)}</dd>
          <dt>You pay</dt>
          <dd className="num">{kes(goods + fee)}</dd>
        </dl>
      )}
      <p className="hint">You pay only after the seller accepts. The farmer is paid once you confirm the goods arrived.</p>
      <ErrorNotice error={send.error} />
      <button className="btn btn-block" type="submit" disabled={send.busy}>
        {t('offer.send')}
      </button>
    </form>
  );
}

function OwnerControls({ listing, onChange }: { listing: Listing; onChange: () => void }) {
  const toast = useToast();
  const [newPrice, setNewPrice] = useState(String(Number(listing.pricePerKg)));
  const [newQty, setNewQty] = useState(String(Number(listing.quantityKg)));

  const save = useAction(async () => {
    await patch(`/listings/${listing.id}`, {
      version: listing.version,
      ...(Number(newPrice) !== Number(listing.pricePerKg) ? { pricePerKg: newPrice } : {}),
      ...(Number(newQty) !== Number(listing.quantityKg) ? { quantityKg: newQty } : {}),
    });
    toast('Changes saved');
    onChange();
  });
  const move = useAction(async (action: 'pause' | 'resume' | 'withdraw') => {
    await post(`/listings/${listing.id}/${action}`);
    toast(action === 'pause' ? 'Listing paused' : action === 'resume' ? 'Listing is for sale again' : 'Listing withdrawn');
    onChange();
  });
  const editable = listing.status !== 'WITHDRAWN' && listing.status !== 'SOLD_OUT';

  return (
    <div className="panel stack">
      <div className="row-between">
        <h2>Your listing</h2>
        <ListingPill status={listing.status} />
      </div>
      {editable && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void save.run();
          }}
        >
          <Field label="Price per kg" hint="Buyers see the new price straight away.">
            {(id) => (
              <UnitInput
                id={id}
                unit="KES"
                inputMode="decimal"
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value.replace(/[^\d.]/g, ''))}
              />
            )}
          </Field>
          <Field label="Total quantity" hint={`${kg(listing.reservedKg)} is held for orders and ${kg(listing.soldKg)} is sold.`}>
            {(id) => (
              <UnitInput
                id={id}
                unit="kg"
                inputMode="decimal"
                value={newQty}
                onChange={(e) => setNewQty(e.target.value.replace(/[^\d.]/g, ''))}
              />
            )}
          </Field>
          <ErrorNotice error={save.error} />
          <button className="btn" type="submit" disabled={save.busy}>
            Save changes
          </button>
        </form>
      )}
      <div className="row">
        {listing.status === 'ACTIVE' && (
          <button className="btn btn-quiet btn-sm" disabled={move.busy} onClick={() => void move.run('pause')}>
            Pause sales
          </button>
        )}
        {(listing.status === 'PAUSED' || listing.status === 'EXPIRED') && (
          <button className="btn btn-sm" disabled={move.busy} onClick={() => void move.run('resume')}>
            Put back on sale
          </button>
        )}
        {editable && (
          <button
            className="btn btn-danger btn-sm"
            disabled={move.busy}
            onClick={() => {
              if (window.confirm('Withdraw this listing? Buyers will no longer see it.')) void move.run('withdraw');
            }}
          >
            Withdraw listing
          </button>
        )}
      </div>
      <ErrorNotice error={move.error} />
    </div>
  );
}

export function ListingDetail() {
  const { id } = useParams();
  const { t } = useT();
  const { user } = useAuth();
  const { data: listing, loading, error, reload } = useQuery<Listing>(id ? `/listings/${id}` : null);
  const mine = useMemo(() => listing && user && listing.sellerId === user.id, [listing, user]);

  usePageMeta({
    title: listing
      ? `${listing.crop}, grade ${listing.grade}: KES ${price(listing.pricePerKg)} per kg in ${listing.subCounty}, ${listing.county} | AgriLink`
      : 'Produce for sale | AgriLink',
    description: listing
      ? `${Number(listing.availableKg).toLocaleString('en-KE')} kg of ${listing.crop.toLowerCase()} (grade ${listing.grade}) for sale in ${listing.subCounty}, ${listing.county}. Asking KES ${price(listing.pricePerKg)} per kg. Make an offer and pay with M-Pesa.`
      : undefined,
    path: id ? `/listings/${id}` : undefined,
    noindex: !listing || listing.status !== 'ACTIVE',
  });

  if (loading && !listing) return <Loading />;
  if (error) return <ErrorNotice error={error.status === 404 ? 'This listing is no longer available.' : error} onRetry={reload} />;
  if (!listing) return null;

  const open = listing.status === 'ACTIVE' && Number(listing.availableKg) > 0;

  return (
    <div className="stack">
      <p>
        <Link to="/market">Back to the market</Link>
      </p>
      <div className="cols">
        <div className="stack">
          <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
            <CropSwatch crop={listing.crop} />
            <div className="stack-sm">
              <h1 style={{ fontSize: 'clamp(1.9rem, 4.5vw, 2.8rem)' }}>
                {listing.crop}, grade {listing.grade}
              </h1>
              <p className="muted">
                {listing.subCounty}, {listing.county}
              </p>
            </div>
          </div>
          <div className="row" style={{ gap: 28 }}>
            <div className="price-big" style={{ fontSize: '2.8rem' }}>
              {price(listing.pricePerKg)}
              <small>KES {t('listing.perKg')}, asking price</small>
            </div>
            <div className="price-big" style={{ fontSize: '2.2rem' }}>
              {Number(listing.availableKg).toLocaleString('en-KE')}
              <small>kg {t('listing.available')}</small>
            </div>
          </div>
          <dl className="kv">
            <dt>Seller</dt>
            <dd>
              {listing.seller?.name} {listing.seller?.verified && <VerifiedMark />}
            </dd>
            {listing.harvestDate && (
              <>
                <dt>{t('listing.harvest')}</dt>
                <dd>{day(listing.harvestDate)}</dd>
              </>
            )}
            <dt>Quantity listed</dt>
            <dd>{kg(listing.quantityKg)}</dd>
          </dl>
          {listing.description && <p>{listing.description}</p>}
          {!open && !mine && <div className="notice notice-wait">This produce is not open for offers right now.</div>}
        </div>

        <div>
          {mine ? (
            <OwnerControls listing={listing} onChange={reload} />
          ) : !user ? (
            <div className="panel stack">
              <h2>{t('listing.makeOffer')}</h2>
              <p>{t('listing.signInToOffer')}.</p>
              <div className="row">
                <Link className="btn" to="/signin" state={{ from: `/listings/${listing.id}` }}>
                  {t('nav.signIn')}
                </Link>
                <Link className="btn btn-quiet" to="/join">
                  {t('nav.join')}
                </Link>
              </div>
            </div>
          ) : user.role === 'BUYER' ? (
            open ? (
              <OfferForm listing={listing} />
            ) : null
          ) : (
            <div className="panel">
              <p>Only buyers can make offers. You are signed in as a {user.role === 'FARMER' ? 'farmer' : 'administrator'}.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
