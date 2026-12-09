import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { deliveryLabel, ErrorNotice, Field, Loading, OrderPill, UnitInput } from '../components/ui';
import { get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAction, useQuery, useToast } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { kes, kg, looksLikePhone, price, when } from '../lib/format';
import type { OrderDetail, Payment } from '../lib/types';
import { usePageMeta } from '../lib/seo';

const PAY_KEY = (orderId: string) => `agrilink.payment.${orderId}`;
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(16).slice(2)}`);

/** Starts the M-Pesa prompt, then watches the payment until the phone has answered. */
function PayPanel({ order, onPaid }: { order: OrderDetail; onPaid: () => void }) {
  const { t } = useT();
  const { user } = useAuth();
  const toast = useToast();
  const [phone, setPhone] = useState(user?.phone.replace(/^\+254/, '0') ?? '');
  const [payment, setPayment] = useState<Payment | null>(null);
  const [slow, setSlow] = useState(false);
  const keyRef = useRef(newKey());
  const startedAt = useRef(0);

  const poll = useCallback(
    async (id: string) => {
      try {
        const p = await get<Payment>(`/payments/${id}`);
        setPayment(p);
        if (p.status === 'SUCCEEDED') {
          sessionStorage.removeItem(PAY_KEY(order.id));
          toast('Payment received');
          onPaid();
        } else if (p.status !== 'PENDING' && p.status !== 'CREATED') {
          sessionStorage.removeItem(PAY_KEY(order.id));
        }
      } catch {
        /* keep polling; a dropped connection should not look like a failed payment */
      }
    },
    [order.id, onPaid, toast],
  );

  useEffect(() => {
    const saved = sessionStorage.getItem(PAY_KEY(order.id));
    if (saved && !payment) {
      startedAt.current = Date.now();
      void poll(saved);
    }
  }, [order.id, payment, poll]);

  useEffect(() => {
    if (!payment || (payment.status !== 'PENDING' && payment.status !== 'CREATED')) return;
    const timer = setInterval(() => {
      if (Date.now() - startedAt.current > 90_000) setSlow(true);
      void poll(payment.id);
    }, 3000);
    return () => clearInterval(timer);
  }, [payment, poll]);

  const start = useAction(async () => {
    startedAt.current = Date.now();
    setSlow(false);
    const p = await post<Payment>(`/orders/${order.id}/pay`, { phone }, { 'Idempotency-Key': keyRef.current });
    sessionStorage.setItem(PAY_KEY(order.id), p.id);
    setPayment(p);
  });

  const waiting = payment && (payment.status === 'PENDING' || payment.status === 'CREATED');
  const failed = payment && (payment.status === 'FAILED' || payment.status === 'EXPIRED');
  const review = payment?.status === 'REQUIRES_REVIEW';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (looksLikePhone(phone)) void start.run();
  };

  if (waiting) {
    return (
      <div className="panel stack" role="status" aria-live="polite">
        <div className="waiting">
          <span className="waiting-dot" aria-hidden="true" />
          <div>
            <h2 style={{ fontSize: '1.3rem' }}>Check your phone</h2>
            <p>
              Enter your M-Pesa PIN to pay <b>{kes(order.total)}</b> from {phone}.
            </p>
          </div>
        </div>
        {slow && (
          <p className="muted">
            This is taking longer than usual. If you have already entered your PIN, wait a little: this page updates by itself. Please do
            not pay twice.
          </p>
        )}
      </div>
    );
  }

  return (
    <form className="panel stack" onSubmit={submit}>
      <h2>Pay for this order</h2>
      {failed && (
        <div className="notice notice-bad" role="alert">
          {payment?.failureReason ?? 'The payment did not go through.'} You have not been charged for this attempt.
        </div>
      )}
      {review && (
        <div className="notice notice-wait" role="status">
          We could not confirm this payment yet. Check your M-Pesa messages. If money left your account, AgriLink will confirm it shortly.
          Do not pay again.
        </div>
      )}
      {!review && (
        <>
          <Field label="M-Pesa number" hint="You will get a prompt on this phone.">
            {(id) => (
              <input
                id={id}
                className="input"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            )}
          </Field>
          <ErrorNotice error={start.error} />
          <button
            className="btn btn-block"
            type="submit"
            disabled={start.busy || !looksLikePhone(phone)}
            onClick={() => {
              if (failed) keyRef.current = newKey();
            }}
          >
            {t('order.pay')}: {kes(order.total)}
          </button>
          <p className="hint">The money is paid to AgriLink and released to the farmer after you confirm the goods arrived.</p>
        </>
      )}
    </form>
  );
}

function ActionPanel({ order, reload }: { order: OrderDetail; reload: () => void }) {
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const isBuyer = user?.id === order.buyerId;
  const isSeller = user?.id === order.sellerId;
  const [delivered, setDelivered] = useState(String(Number(order.quantityKg)));
  const [accepted, setAccepted] = useState(String(Number(order.delivery.deliveredKg ?? order.quantityKg)));
  const [reason, setReason] = useState('');

  const call = useAction(async (path: string, body?: unknown, message?: string) => {
    await post(`/orders/${order.id}/${path}`, body);
    if (message) toast(message);
    reload();
  });
  const dispute = useAction(async () => {
    await post(`/orders/${order.id}/disputes`, { reason: reason.trim() });
    toast('Problem reported. AgriLink will review it.');
    reload();
  });

  const canDispute = (order.status === 'CONFIRMED' || order.status === 'IN_FULFILMENT') && (isBuyer || isSeller);

  return (
    <div className="stack">
      {isSeller && order.status === 'CONFIRMED' && (
        <div className="panel stack">
          <h2>Payment received</h2>
          <p>
            The buyer has paid.{' '}
            {order.deliveryMode === 'COLLECT'
              ? 'Get the produce ready for collection.'
              : `Deliver to ${order.deliveryLocation ?? 'the buyer'}.`}
          </p>
          <button className="btn" disabled={call.busy} onClick={() => void call.run('dispatch', {}, 'Marked as dispatched')}>
            {order.deliveryMode === 'COLLECT' ? 'Mark as ready for collection' : t('order.dispatch')}
          </button>
        </div>
      )}

      {isSeller && order.status === 'IN_FULFILMENT' && order.delivery.status === 'DISPATCHED' && (
        <form
          className="panel stack"
          onSubmit={(e) => {
            e.preventDefault();
            void call.run('delivered', { deliveredKg: delivered }, 'Delivery recorded');
          }}
        >
          <h2>{t('order.delivered')}</h2>
          <p>Enter the weight the buyer actually received. They will then confirm.</p>
          <Field label="Weight delivered">
            {(id) => (
              <UnitInput
                id={id}
                unit="kg"
                inputMode="decimal"
                value={delivered}
                onChange={(e) => setDelivered(e.target.value.replace(/[^\d.]/g, ''))}
              />
            )}
          </Field>
          <button className="btn" type="submit" disabled={call.busy || !(Number(delivered) > 0)}>
            Record delivery
          </button>
        </form>
      )}

      {isSeller && order.status === 'IN_FULFILMENT' && order.delivery.status === 'DELIVERED' && (
        <div className="notice notice-wait">
          Delivery recorded. Waiting for the buyer to confirm they received {kg(order.delivery.deliveredKg ?? 0)}.
        </div>
      )}

      {isBuyer && order.status === 'IN_FULFILMENT' && order.delivery.status === 'DELIVERED' && (
        <form
          className="panel stack"
          onSubmit={(e) => {
            e.preventDefault();
            void call.run('accept', { acceptedKg: accepted }, 'Thank you. The farmer will be paid.');
          }}
        >
          <h2>{t('order.confirmReceipt')}</h2>
          <p>The seller says they delivered {kg(order.delivery.deliveredKg ?? 0)}. Confirm how much you accept.</p>
          <Field
            label="Weight you accept"
            hint="If part of the produce was not good enough, enter a smaller weight. You will be refunded for the rest."
          >
            {(id) => (
              <UnitInput
                id={id}
                unit="kg"
                inputMode="decimal"
                value={accepted}
                onChange={(e) => setAccepted(e.target.value.replace(/[^\d.]/g, ''))}
              />
            )}
          </Field>
          <button className="btn" type="submit" disabled={call.busy || !(Number(accepted) > 0)}>
            Confirm and release payment
          </button>
        </form>
      )}

      {isBuyer && order.status === 'IN_FULFILMENT' && order.delivery.status === 'DISPATCHED' && (
        <div className="notice notice-wait">The seller has dispatched your order. You can confirm once they record the delivery.</div>
      )}
      {isBuyer && order.status === 'CONFIRMED' && (
        <div className="notice notice-ok">You have paid. Waiting for the seller to dispatch.</div>
      )}

      {isBuyer && order.status === 'AWAITING_PAYMENT' && (
        <div>
          <button
            className="btn btn-danger btn-sm"
            disabled={call.busy}
            onClick={() => {
              if (window.confirm('Cancel this order? The produce goes back on sale.')) void call.run('cancel', {}, 'Order cancelled');
            }}
          >
            {t('order.cancel')}
          </button>
        </div>
      )}

      {order.status === 'DISPUTED' && (
        <div className="notice notice-bad">
          A problem was reported on this order. AgriLink is reviewing it and will decide how to settle it fairly. Nobody is paid until then.
        </div>
      )}
      {order.status === 'FULFILLED' && isSeller && (
        <div className="notice notice-ok">The buyer confirmed receipt. AgriLink will pay you by M-Pesa shortly.</div>
      )}
      {order.status === 'CLOSED' && isSeller && <div className="notice notice-ok">You have been paid for this order.</div>}
      {order.status === 'CANCELLED' && <div className="notice">This order was cancelled.</div>}

      <ErrorNotice error={call.error} />

      {canDispute && (
        <details className="panel-flat">
          <summary>{t('order.report')}</summary>
          <form
            className="stack"
            style={{ marginTop: 10 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim().length >= 10) void dispute.run();
            }}
          >
            <Field
              label="What went wrong?"
              hint="Say what happened in at least 10 characters. AgriLink will hold the money until it is sorted."
            >
              {(id) => (
                <textarea id={id} className="textarea" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
              )}
            </Field>
            <ErrorNotice error={dispute.error} />
            <button className="btn btn-danger btn-sm" type="submit" disabled={dispute.busy || reason.trim().length < 10}>
              Send report
            </button>
          </form>
        </details>
      )}
    </div>
  );
}

function Steps({ order }: { order: OrderDetail }) {
  const d = order.delivery;
  const s = order.status;
  const paid = s !== 'AWAITING_PAYMENT' && s !== 'CANCELLED';
  const accepted = s === 'FULFILLED' || s === 'CLOSED';
  const items: Array<{ label: string; state: 'done' | 'now' | 'todo'; at?: string | null }> = [
    { label: 'Offer accepted, order created', state: 'done', at: order.createdAt },
    { label: 'Buyer pays by M-Pesa', state: paid ? 'done' : 'now' },
    { label: 'Seller dispatches', state: d.dispatchedAt ? 'done' : s === 'CONFIRMED' ? 'now' : 'todo', at: d.dispatchedAt },
    { label: 'Delivery recorded', state: d.deliveredAt ? 'done' : d.dispatchedAt ? 'now' : 'todo', at: d.deliveredAt },
    { label: 'Buyer confirms the goods', state: accepted ? 'done' : d.deliveredAt && s === 'IN_FULFILMENT' ? 'now' : 'todo' },
    { label: 'Farmer is paid', state: s === 'CLOSED' ? 'done' : s === 'FULFILLED' ? 'now' : 'todo' },
  ];
  return (
    <ol className="steps" aria-label="Order progress">
      {items.map((i) => (
        <li key={i.label} className={i.state === 'todo' ? '' : i.state} aria-current={i.state === 'now' ? 'step' : undefined}>
          {i.label}
          {i.at && <span className="when">{when(i.at)}</span>}
        </li>
      ))}
    </ol>
  );
}

export function OrderDetailPage() {
  usePageMeta({ title: 'Order | AgriLink', noindex: true });
  const { id } = useParams();
  const { user } = useAuth();
  const { data: order, loading, error, reload } = useQuery<OrderDetail>(id ? `/orders/${id}` : null);
  const isBuyer = !!order && user?.id === order.buyerId;
  const farmerView = !!order && user?.id === order.sellerId;

  if (loading && !order) return <Loading />;
  if (error) return <ErrorNotice error={error.status === 404 ? 'We could not find that order.' : error} onRetry={reload} />;
  if (!order) return null;

  const other = farmerView ? order.buyer : order.seller;
  const delivery = order.delivery;

  return (
    <div className="stack">
      <p>
        <Link to="/my/orders">Back to orders</Link>
      </p>
      <div className="row-between">
        <h1 style={{ fontSize: 'clamp(1.9rem, 4.5vw, 2.6rem)' }}>
          {order.cropSnapshot}, {kg(order.quantityKg)}
        </h1>
        <OrderPill status={order.status} />
      </div>

      <div className="cols">
        <div className="stack">
          {order.status === 'AWAITING_PAYMENT' && isBuyer && <PayPanel order={order} onPaid={reload} />}
          {order.status === 'AWAITING_PAYMENT' && farmerView && (
            <div className="notice notice-wait">
              Waiting for the buyer to pay. Orders not paid within 30 minutes are cancelled and the produce goes back on sale.
            </div>
          )}
          <ActionPanel order={order} reload={reload} />
          {order.status !== 'CANCELLED' && (
            <div className="panel-flat">
              <h3 style={{ marginBottom: 14 }}>Progress</h3>
              <Steps order={order} />
            </div>
          )}
        </div>

        <div className="stack">
          <div className="receipt-wrap">
            <div className="receipt">
              <h3>Order</h3>
              <div className="receipt-no">{order.orderNumber}</div>
              <dl>
                <div className="line">
                  <dt>Produce</dt>
                  <dd>
                    {order.cropSnapshot}, grade {order.gradeSnapshot}
                  </dd>
                </div>
                <div className="line">
                  <dt>Quantity</dt>
                  <dd>{kg(order.quantityKg)}</dd>
                </div>
                <div className="line">
                  <dt>Agreed price</dt>
                  <dd>KES {price(order.pricePerKg)} per kg</dd>
                </div>
                <div className="line">
                  <dt>Goods value</dt>
                  <dd>{kes(order.subtotal)}</dd>
                </div>
                <div className="line">
                  <dt>AgriLink fee (paid by buyer)</dt>
                  <dd>{kes(order.platformFee)}</dd>
                </div>
                <div className="line total">
                  <dt>{farmerView ? 'Buyer pays' : 'You pay'}</dt>
                  <dd>{kes(order.total)}</dd>
                </div>
              </dl>
              {farmerView && (
                <p className="hint" style={{ marginTop: 10 }}>
                  You receive the full goods value of {kes(order.subtotal)}. The fee is not taken from you.
                </p>
              )}
            </div>
          </div>

          <div className="panel-flat">
            <dl className="kv">
              <dt>{farmerView ? 'Buyer' : 'Seller'}</dt>
              <dd>{other.name}</dd>
              {other.phone && (
                <>
                  <dt>Phone</dt>
                  <dd>
                    <a href={`tel:${other.phone}`}>{other.phone}</a>
                  </dd>
                </>
              )}
              <dt>Collection</dt>
              <dd>{order.deliveryMode === 'COLLECT' ? 'Buyer collects' : `Deliver to ${order.deliveryLocation ?? 'buyer'}`}</dd>
              <dt>Delivery</dt>
              <dd>{deliveryLabel(delivery.status)}</dd>
              {delivery.deliveredKg && (
                <>
                  <dt>Delivered</dt>
                  <dd>{kg(delivery.deliveredKg)}</dd>
                </>
              )}
              {delivery.acceptedKg && (
                <>
                  <dt>Accepted</dt>
                  <dd>{kg(delivery.acceptedKg)}</dd>
                </>
              )}
            </dl>
            {!other.phone && order.status === 'AWAITING_PAYMENT' && (
              <p className="hint" style={{ marginTop: 10 }}>
                Phone numbers are shared once the order is paid.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
