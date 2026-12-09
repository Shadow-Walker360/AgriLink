import { FormEvent, ReactNode, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { Empty, ErrorNotice, Loading, Pill } from '../../components/ui';
import { post } from '../../lib/api';
import { useAction, useQuery, useToast } from '../../lib/hooks';
import { day, kes, when } from '../../lib/format';
import { usePageMeta } from '../../lib/seo';

interface Overview {
  users: number;
  activeListings: number;
  ordersByStatus: Record<string, number>;
  completedGoodsValue: string;
  completedFees: string;
  needsAttention: { paymentsToReview: number; openDisputes: number; settlementsToPay: number; refundsToPay: number };
}

const RECEIPT = /^[A-Z0-9]{8,14}$/;

function Table({ head, children, right = [] }: { head: string[]; children: ReactNode; right?: number[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={h} className={right.includes(i) ? 'r' : undefined}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function List<T>({ q, empty, children }: { q: ReturnType<typeof useQuery<T[]>>; empty: string; children: (rows: T[]) => ReactNode }) {
  if (q.loading && !q.data) return <Loading />;
  if (q.error) return <ErrorNotice error={q.error} onRetry={q.reload} />;
  if (!q.data || q.data.length === 0) return <Empty title={empty} />;
  return <>{children(q.data)}</>;
}

/* ---------------- overview ---------------- */

function OverviewTab({ data }: { data: Overview | undefined }) {
  if (!data) return <Loading />;
  const a = data.needsAttention;
  const items: Array<[string, number, string]> = [
    ['Farmers to pay', a.settlementsToPay, 'settlements'],
    ['Refunds to pay', a.refundsToPay, 'refunds'],
    ['Open disputes', a.openDisputes, 'disputes'],
    ['Payments to review', a.paymentsToReview, 'payments'],
  ];
  return (
    <div className="stack">
      <div className="stats">
        {items.map(([label, n, to]) => (
          <NavLink
            key={to}
            to={`/admin/${to}`}
            className={`stat ${n > 0 ? 'alert' : ''}`}
            style={{ textDecoration: 'none', color: 'inherit' }}
          >
            <b>{n}</b>
            {label}
          </NavLink>
        ))}
      </div>
      <div className="stats">
        <div className="stat">
          <b>{data.users}</b>People signed up
        </div>
        <div className="stat">
          <b>{data.activeListings}</b>Listings for sale
        </div>
        <div className="stat">
          <b>{kes(data.completedGoodsValue)}</b>Goods value completed
        </div>
        <div className="stat">
          <b>{kes(data.completedFees)}</b>Fees earned
        </div>
      </div>
      <div className="panel-flat">
        <h3 style={{ marginBottom: 10 }}>Orders by stage</h3>
        {Object.keys(data.ordersByStatus).length === 0 ? (
          <p className="muted">No orders yet.</p>
        ) : (
          <div className="row">
            {Object.entries(data.ordersByStatus).map(([s, n]) => (
              <Pill key={s}>
                {s.toLowerCase().replace('_', ' ')}: {n}
              </Pill>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- payments needing review ---------------- */

interface ReviewPayment {
  id: string;
  orderNumber: string;
  buyerName: string;
  amount: string;
  payerPhone: string;
  failureReason: string | null;
  createdAt: string;
}

function ReviewRow({ p, reload }: { p: ReviewPayment; reload: () => void }) {
  const toast = useToast();
  const [receipt, setReceipt] = useState('');
  const [note, setNote] = useState('');
  const run = useAction(async (action: 'CONFIRM' | 'REJECT') => {
    await post(`/admin/payments/${p.id}/review`, { action, note, ...(action === 'CONFIRM' ? { receipt: receipt.toUpperCase() } : {}) });
    toast(action === 'CONFIRM' ? 'Payment confirmed' : 'Payment rejected');
    reload();
  });
  return (
    <tr>
      <td>
        <b>{p.orderNumber}</b>
        <br />
        <span className="muted small">{when(p.createdAt)}</span>
      </td>
      <td>
        {p.buyerName}
        <br />
        <span className="muted small">{p.payerPhone}</span>
      </td>
      <td className="r num">{kes(p.amount)}</td>
      <td style={{ minWidth: 280 }}>
        <p className="small">{p.failureReason}</p>
        <div className="stack-sm" style={{ marginTop: 8 }}>
          <input
            className="input"
            placeholder="M-Pesa receipt from the till statement"
            aria-label="M-Pesa receipt"
            value={receipt}
            onChange={(e) => setReceipt(e.target.value.toUpperCase())}
          />
          <input
            className="input"
            placeholder="Note (what you checked)"
            aria-label="Note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="row">
            <button
              className="btn btn-sm"
              disabled={run.busy || !RECEIPT.test(receipt) || note.trim().length < 5}
              onClick={() => void run.run('CONFIRM')}
            >
              Confirm payment
            </button>
            <button className="btn btn-danger btn-sm" disabled={run.busy || note.trim().length < 5} onClick={() => void run.run('REJECT')}>
              Reject
            </button>
          </div>
          <ErrorNotice error={run.error} />
        </div>
      </td>
    </tr>
  );
}

function PaymentsTab() {
  const q = useQuery<ReviewPayment[]>('/admin/payments/review');
  return (
    <div className="stack">
      <p className="muted">
        Payments we could not confirm automatically. Check the till statement for a matching amount and phone number before confirming.
      </p>
      <List q={q} empty="Nothing to review">
        {(rows) => (
          <Table head={['Order', 'Buyer', 'Amount', 'What happened']} right={[2]}>
            {rows.map((p) => (
              <ReviewRow key={p.id} p={p} reload={q.reload} />
            ))}
          </Table>
        )}
      </List>
    </div>
  );
}

/* ---------------- payouts: farmers and refunds ---------------- */

interface Payout {
  id: string;
  orderNumber: string;
  status: string;
  createdAt: string;
  completedAt: string | null;
  payoutReference: string | null;
  name: string;
  phone: string;
  amount: string;
  note?: string;
}

function PayoutRow({ p, kind, reload }: { p: Payout; kind: 'settlements' | 'refunds'; reload: () => void }) {
  const toast = useToast();
  const [ref, setRef] = useState('');
  const pay = useAction(async () => {
    await post(`/admin/${kind}/${p.id}/pay`, { payoutReference: ref.toUpperCase() });
    toast('Payout recorded');
    reload();
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (RECEIPT.test(ref)) void pay.run();
  };
  return (
    <tr>
      <td>
        <b>{p.orderNumber}</b>
        <br />
        <span className="muted small">{when(p.createdAt)}</span>
      </td>
      <td>
        {p.name}
        <br />
        <b className="num">{p.phone}</b>
      </td>
      <td className="r num">
        <b>{kes(p.amount)}</b>
        {p.note && (
          <>
            <br />
            <span className="muted small">{p.note}</span>
          </>
        )}
      </td>
      <td style={{ minWidth: 260 }}>
        <form className="stack-sm" onSubmit={submit}>
          <input
            className="input"
            aria-label="M-Pesa receipt of your payout"
            placeholder="M-Pesa receipt of the payout"
            value={ref}
            onChange={(e) => setRef(e.target.value.toUpperCase())}
          />
          <button className="btn btn-sm" type="submit" disabled={pay.busy || !RECEIPT.test(ref)}>
            Record as paid
          </button>
          <ErrorNotice error={pay.error} />
        </form>
      </td>
    </tr>
  );
}

function PayoutsTab({ kind }: { kind: 'settlements' | 'refunds' }) {
  const settlements = kind === 'settlements';
  const pending = useQuery<any[]>(`/admin/${kind}?status=${settlements ? 'PENDING_APPROVAL' : 'PENDING'}`);
  const done = useQuery<any[]>(`/admin/${kind}?status=COMPLETED`);
  const rows: ReturnType<typeof useQuery<Payout[]>> = {
    ...pending,
    data: pending.data?.map((r) => ({
      id: r.id,
      orderNumber: r.orderNumber,
      status: r.status,
      createdAt: r.createdAt,
      completedAt: r.completedAt,
      payoutReference: r.payoutReference,
      name: settlements ? r.sellerName : r.buyerName,
      phone: settlements ? r.sellerPhone : r.buyerPhone,
      amount: settlements ? r.netAmount : r.amount,
      note: settlements ? `Goods ${kes(r.netAmount)}, fee kept ${kes(r.feeAmount)}` : r.reason,
    })),
  };
  return (
    <div className="stack">
      <p className="muted">
        {settlements
          ? 'Send each farmer their money by M-Pesa from the till, then enter the M-Pesa receipt of that payment. The order closes when you record it.'
          : 'Send each buyer their refund by M-Pesa, then enter the M-Pesa receipt of that payment.'}
      </p>
      <List q={rows} empty={settlements ? 'No farmers waiting to be paid' : 'No refunds waiting'}>
        {(data) => (
          <Table head={['Order', settlements ? 'Pay this farmer' : 'Refund this buyer', 'Amount', 'Record payout']} right={[2]}>
            {data.map((p) => (
              <PayoutRow
                key={p.id}
                p={p}
                kind={kind}
                reload={() => {
                  pending.reload();
                  done.reload();
                }}
              />
            ))}
          </Table>
        )}
      </List>
      {done.data && done.data.length > 0 && (
        <details>
          <summary>Paid out ({done.data.length})</summary>
          <Table head={['Order', 'Person', 'Amount', 'M-Pesa receipt', 'Paid']} right={[2]}>
            {done.data.map((r) => (
              <tr key={r.id}>
                <td>{r.orderNumber}</td>
                <td>{settlements ? r.sellerName : r.buyerName}</td>
                <td className="r num">{kes(settlements ? r.netAmount : r.amount)}</td>
                <td className="num">{r.payoutReference}</td>
                <td>{day(r.completedAt)}</td>
              </tr>
            ))}
          </Table>
        </details>
      )}
    </div>
  );
}

/* ---------------- disputes ---------------- */

interface AdminDispute {
  id: string;
  orderNumber: string;
  orderTotal: string;
  reason: string;
  status: 'OPEN' | 'RESOLVED';
  resolution: string | null;
  refundBuyer: boolean | null;
  raisedByName: string;
  raisedByRole: string;
  createdAt: string;
}

function DisputeRow({ d, reload }: { d: AdminDispute; reload: () => void }) {
  const toast = useToast();
  const [outcome, setOutcome] = useState<'REFUND_BUYER' | 'PAY_SELLER'>('REFUND_BUYER');
  const [acceptedKg, setAcceptedKg] = useState('');
  const [note, setNote] = useState('');
  const run = useAction(async () => {
    await post(`/admin/disputes/${d.id}/resolve`, { outcome, note, ...(outcome === 'PAY_SELLER' && acceptedKg ? { acceptedKg } : {}) });
    toast('Dispute resolved');
    reload();
  });
  return (
    <tr>
      <td>
        <b>{d.orderNumber}</b>
        <br />
        <span className="muted small">{kes(d.orderTotal)}</span>
      </td>
      <td style={{ maxWidth: 320 }}>
        <p>{d.reason}</p>
        <p className="muted small">
          Raised by {d.raisedByName} ({d.raisedByRole.toLowerCase()}), {when(d.createdAt)}
        </p>
      </td>
      <td style={{ minWidth: 280 }}>
        {d.status === 'RESOLVED' ? (
          <p className="small">
            {d.refundBuyer ? 'Buyer refunded' : 'Seller paid'}. {d.resolution}
          </p>
        ) : (
          <div className="stack-sm">
            <select className="select" aria-label="Decision" value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}>
              <option value="REFUND_BUYER">Refund the buyer in full</option>
              <option value="PAY_SELLER">Pay the seller</option>
            </select>
            {outcome === 'PAY_SELLER' && (
              <input
                className="input"
                aria-label="Accepted kg"
                inputMode="decimal"
                placeholder="kg accepted (blank = all delivered)"
                value={acceptedKg}
                onChange={(e) => setAcceptedKg(e.target.value.replace(/[^\d.]/g, ''))}
              />
            )}
            <textarea
              className="textarea"
              style={{ minHeight: 64 }}
              aria-label="Reason for the decision"
              placeholder="Why you decided this"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button className="btn btn-sm" disabled={run.busy || note.trim().length < 5} onClick={() => void run.run()}>
              Resolve dispute
            </button>
            <ErrorNotice error={run.error} />
          </div>
        )}
      </td>
    </tr>
  );
}

function DisputesTab() {
  const q = useQuery<AdminDispute[]>('/admin/disputes');
  return (
    <List q={q} empty="No disputes">
      {(rows) => (
        <Table head={['Order', 'What was reported', 'Decision']}>
          {[...rows]
            .sort((a, b) => Number(a.status === 'RESOLVED') - Number(b.status === 'RESOLVED'))
            .map((d) => (
              <DisputeRow key={d.id} d={d} reload={q.reload} />
            ))}
        </Table>
      )}
    </List>
  );
}

/* ---------------- users ---------------- */

interface AdminUser {
  id: string;
  fullName: string;
  phone: string;
  role: string;
  status: string;
  verification: string;
  county: string | null;
  createdAt: string;
}

function UsersTab() {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim());
  if (role) params.set('role', role);
  const q = useQuery<AdminUser[]>(`/admin/users${params.size ? `?${params}` : ''}`);
  const change = useAction(async (id: string, body: object, message: string) => {
    await post(`/admin/users/${id}`, body);
    toast(message);
    q.reload();
  });
  return (
    <div className="stack">
      <div className="row">
        <input
          className="input"
          style={{ maxWidth: 320 }}
          aria-label="Search by name or phone"
          placeholder="Search by name or phone"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" style={{ maxWidth: 200 }} aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">Everyone</option>
          <option value="FARMER">Farmers</option>
          <option value="BUYER">Buyers</option>
          <option value="ADMIN">Admins</option>
        </select>
      </div>
      <ErrorNotice error={change.error} />
      <List q={q} empty="Nobody matches that search">
        {(rows) => (
          <Table head={['Name', 'Role', 'Joined', 'Status', '']}>
            {rows.map((u) => (
              <tr key={u.id}>
                <td>
                  <b>{u.fullName}</b>
                  <br />
                  <span className="muted small">
                    {u.phone}
                    {u.county && `, ${u.county}`}
                  </span>
                </td>
                <td>{u.role.toLowerCase()}</td>
                <td>{day(u.createdAt)}</td>
                <td>
                  <div className="row" style={{ gap: 6 }}>
                    <Pill tone={u.verification === 'VERIFIED' ? 'ok' : 'quiet'}>{u.verification.toLowerCase()}</Pill>
                    {u.status === 'SUSPENDED' && <Pill tone="bad">suspended</Pill>}
                  </div>
                </td>
                <td>
                  {u.role !== 'ADMIN' && (
                    <div className="row" style={{ gap: 6 }}>
                      {u.verification !== 'VERIFIED' && (
                        <button
                          className="btn btn-sm btn-quiet"
                          disabled={change.busy}
                          onClick={() => void change.run(u.id, { verification: 'VERIFIED' }, `${u.fullName} is verified`)}
                        >
                          Verify
                        </button>
                      )}
                      {u.status === 'ACTIVE' ? (
                        <button
                          className="btn btn-sm btn-danger"
                          disabled={change.busy}
                          onClick={() => {
                            if (window.confirm(`Suspend ${u.fullName}? They are signed out straight away.`))
                              void change.run(u.id, { status: 'SUSPENDED' }, `${u.fullName} is suspended`);
                          }}
                        >
                          Suspend
                        </button>
                      ) : (
                        <button
                          className="btn btn-sm btn-quiet"
                          disabled={change.busy}
                          onClick={() => void change.run(u.id, { status: 'ACTIVE' }, `${u.fullName} can sign in again`)}
                        >
                          Reinstate
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </List>
    </div>
  );
}

/* ---------------- ledger ---------------- */

interface TrialBalance {
  accounts: Array<{ code: string; type: string; debit: string; credit: string }>;
  totalDebit: string;
  totalCredit: string;
  balanced: boolean;
}

function LedgerTab() {
  const q = useQuery<TrialBalance>('/admin/ledger/trial-balance');
  if (q.loading && !q.data) return <Loading />;
  if (q.error) return <ErrorNotice error={q.error} onRetry={q.reload} />;
  if (!q.data) return null;
  const t = q.data;
  return (
    <div className="stack">
      <div className={`notice ${t.balanced ? 'notice-ok' : 'notice-bad'}`} role="status">
        {t.balanced ? 'The books balance: total debits equal total credits.' : 'The books do not balance. Stop payouts and investigate.'}
      </div>
      <Table head={['Account', 'Type', 'Debits', 'Credits']} right={[2, 3]}>
        {t.accounts.map((a) => (
          <tr key={a.code}>
            <td>{a.code.replace('SELLER_PAYABLE:', 'Owed to farmer ').replace(/(Owed to farmer [0-9a-f]{8}).*/, '$1')}</td>
            <td>{a.type.toLowerCase()}</td>
            <td className="r num">{kes(a.debit)}</td>
            <td className="r num">{kes(a.credit)}</td>
          </tr>
        ))}
        <tr>
          <td>
            <b>Total</b>
          </td>
          <td />
          <td className="r num">
            <b>{kes(t.totalDebit)}</b>
          </td>
          <td className="r num">
            <b>{kes(t.totalCredit)}</b>
          </td>
        </tr>
      </Table>
    </div>
  );
}

/* ---------------- shell ---------------- */

export function AdminPage() {
  usePageMeta({ title: 'Administration | AgriLink', noindex: true });
  const overview = useQuery<Overview>('/admin/overview');
  const a = overview.data?.needsAttention;
  const badge = (n?: number) => (n ? <span className="badge-count">{n}</span> : null);
  return (
    <div className="stack">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <h1 style={{ fontSize: '2.4rem' }}>Administration</h1>
      </div>
      <nav className="tabs" aria-label="Admin sections">
        <NavLink to="/admin" end>
          Overview
        </NavLink>
        <NavLink to="/admin/settlements">Pay farmers{badge(a?.settlementsToPay)}</NavLink>
        <NavLink to="/admin/refunds">Refunds{badge(a?.refundsToPay)}</NavLink>
        <NavLink to="/admin/disputes">Disputes{badge(a?.openDisputes)}</NavLink>
        <NavLink to="/admin/payments">Payments to review{badge(a?.paymentsToReview)}</NavLink>
        <NavLink to="/admin/users">People</NavLink>
        <NavLink to="/admin/ledger">Books</NavLink>
      </nav>
      <Routes>
        <Route index element={<OverviewTab data={overview.data} />} />
        <Route path="settlements" element={<PayoutsTab kind="settlements" />} />
        <Route path="refunds" element={<PayoutsTab kind="refunds" />} />
        <Route path="disputes" element={<DisputesTab />} />
        <Route path="payments" element={<PaymentsTab />} />
        <Route path="users" element={<UsersTab />} />
        <Route path="ledger" element={<LedgerTab />} />
      </Routes>
    </div>
  );
}
