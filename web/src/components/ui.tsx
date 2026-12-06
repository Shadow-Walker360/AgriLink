import { Component, ErrorInfo, ReactNode, useId } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { useT } from '../lib/i18n';
import type { Delivery, Listing, OrderStatus } from '../lib/types';

const CROP_COLOURS: Record<string, string> = {
  Maize: '#946500',
  'Irish potato': '#7d4f33',
  Beans: '#8a2c37',
  Wheat: '#7a6a25',
  Tomatoes: '#b3341f',
  Onions: '#6f3a66',
  Cabbage: '#2a7348',
  'Kale (sukuma wiki)': '#1a5a37',
  Avocado: '#3b5a1c',
};

const CROP_LETTER: Record<string, string> = { 'Irish potato': 'P', 'Kale (sukuma wiki)': 'K' };

export function CropSwatch({ crop }: { crop: string }) {
  return (
    <span className="swatch" style={{ background: CROP_COLOURS[crop] ?? '#17703f' }} aria-hidden="true">
      {CROP_LETTER[crop] ?? crop.charAt(0)}
    </span>
  );
}

export function Pill({ tone, children }: { tone?: 'ok' | 'wait' | 'bad' | 'quiet'; children: ReactNode }) {
  return <span className={`pill ${tone ? `pill-${tone}` : ''}`}>{children}</span>;
}

const ORDER_TONE: Record<OrderStatus, 'ok' | 'wait' | 'bad' | 'quiet'> = {
  AWAITING_PAYMENT: 'wait',
  CONFIRMED: 'ok',
  IN_FULFILMENT: 'ok',
  FULFILLED: 'ok',
  CLOSED: 'quiet',
  CANCELLED: 'quiet',
  DISPUTED: 'bad',
};
const ORDER_KEY: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: 'order.awaiting',
  CONFIRMED: 'order.confirmed',
  IN_FULFILMENT: 'order.fulfilment',
  FULFILLED: 'order.fulfilled',
  CLOSED: 'order.closed',
  CANCELLED: 'order.cancelled',
  DISPUTED: 'order.disputed',
};

export function OrderPill({ status }: { status: OrderStatus }) {
  const { t } = useT();
  return <Pill tone={ORDER_TONE[status]}>{t(ORDER_KEY[status])}</Pill>;
}

const LISTING_LABEL: Record<Listing['status'], [string, 'ok' | 'wait' | 'bad' | 'quiet']> = {
  DRAFT: ['Draft', 'quiet'],
  ACTIVE: ['For sale', 'ok'],
  PAUSED: ['Paused', 'wait'],
  SOLD_OUT: ['Sold out', 'quiet'],
  EXPIRED: ['Expired', 'quiet'],
  WITHDRAWN: ['Withdrawn', 'quiet'],
};
export function ListingPill({ status }: { status: Listing['status'] }) {
  const [label, tone] = LISTING_LABEL[status];
  return <Pill tone={tone}>{label}</Pill>;
}

export function deliveryLabel(status: Delivery['status']): string {
  return {
    NOT_SCHEDULED: 'Not sent yet',
    SCHEDULED: 'Scheduled',
    DISPATCHED: 'On the way',
    DELIVERED: 'Delivered, waiting for buyer',
    ACCEPTED: 'Accepted',
    PARTIALLY_ACCEPTED: 'Partly accepted',
    REJECTED: 'Rejected',
  }[status];
}

export function VerifiedMark() {
  const { t } = useT();
  return (
    <span className="verified" title={t('listing.verified')}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="8" fill="currentColor" />
        <path d="m4.6 8.3 2.3 2.3 4.5-4.9" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="sr-only">{t('listing.verified')}</span>
      <span aria-hidden="true">Verified</span>
    </span>
  );
}

export function Loading() {
  const { t } = useT();
  return (
    <div aria-busy="true" aria-label={t('common.loading')}>
      <div className="skeleton" />
      <div className="skeleton" />
      <div className="skeleton" />
    </div>
  );
}

export function ErrorNotice({ error, onRetry }: { error: ApiError | string | undefined; onRetry?: () => void }) {
  const { t } = useT();
  if (!error) return null;
  const message = typeof error === 'string' ? error : error.message;
  return (
    <div className="notice notice-bad" role="alert">
      <div className="stack-sm">
        <span>{message}</span>
        {onRetry && (
          <span>
            <button type="button" className="btn btn-quiet btn-sm" onClick={onRetry}>
              {t('common.retry')}
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: { to: string; label: string } }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {body && <p className="muted">{body}</p>}
      {action && (
        <Link className="btn" to={action.to}>
          {action.label}
        </Link>
      )}
    </div>
  );
}

interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  children: (id: string, describedBy: string | undefined) => ReactNode;
  className?: string;
}

/** Wires a label, hint and error to its control so screen readers and keyboard users get the same help. */
export function Field({ label, hint, error, children, className }: FieldProps) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`field ${className ?? ''}`}>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {children(id, describedBy)}
      {hint && (
        <span className="hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {error && (
        <span className="hint" style={{ color: 'var(--tomato)', fontWeight: 700 }} id={`${id}-err`}>
          {error}
        </span>
      )}
    </div>
  );
}

export function UnitInput({ unit, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { unit: string }) {
  return (
    <div className="input-unit">
      <input className="input" {...props} />
      <span aria-hidden="true">{unit}</span>
    </div>
  );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }
  render() {
    if (this.state.failed) {
      return (
        <div className="wrap" style={{ paddingBlock: 48 }}>
          <div className="notice notice-bad stack-sm" role="alert">
            <h2>This page hit a problem</h2>
            <p>Your information is safe. Reload the page to continue.</p>
            <span>
              <button className="btn" onClick={() => window.location.reload()}>
                Reload
              </button>
            </span>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
