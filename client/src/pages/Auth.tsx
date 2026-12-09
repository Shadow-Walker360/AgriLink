import { FormEvent, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ErrorNotice, Field } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useAction, useQuery } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { looksLikePhone } from '../lib/format';
import type { Catalog, Role } from '../lib/types';
import { usePageMeta } from '../lib/seo';

function homeFor(role: Role): string {
  return role === 'ADMIN' ? '/admin' : role === 'FARMER' ? '/my/listings' : '/market';
}

export function SignIn() {
  usePageMeta({ title: 'Sign in | AgriLink', noindex: true });
  const { user, signIn } = useAuth();
  const { t } = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction(async () => {
    const u = await signIn(identifier, password);
    navigate(from ?? homeFor(u.role), { replace: true });
  });

  if (user) return <Navigate to={from ?? homeFor(user.role)} replace />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void action.run();
  };

  return (
    <div className="stack" style={{ maxWidth: 520 }}>
      <div className="page-head">
        <h1 style={{ fontSize: '2.4rem' }}>{t('auth.signIn')}</h1>
        <p className="muted">Use the phone number or email you signed up with.</p>
      </div>
      <form className="form" onSubmit={submit} noValidate>
        <Field label={t('auth.phoneOrEmail')}>
          {(id) => (
            <input
              id={id}
              className="input"
              autoComplete="username"
              inputMode="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              required
            />
          )}
        </Field>
        <Field label={t('auth.password')}>
          {(id) => (
            <input
              id={id}
              className="input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          )}
        </Field>
        <ErrorNotice error={action.error} />
        <button className="btn btn-block" type="submit" disabled={action.busy || !identifier || !password}>
          {t('auth.signIn')}
        </button>
      </form>
      <p>
        {t('auth.noAccount')} <Link to="/join">{t('nav.join')}</Link>
      </p>
      <p className="muted small">On a basic phone? Farmers can also sell by dialling the AgriLink USSD code. No smartphone needed.</p>
    </div>
  );
}

export function Join() {
  usePageMeta({
    title: 'Create a free AgriLink account | Farmers and buyers in Kenya',
    description:
      'Join AgriLink to sell your produce at prices you choose, or buy directly from farmers in Uasin Gishu and Nandi. It is free to join.',
    path: '/join',
  });
  const { user, register } = useAuth();
  const { t } = useT();
  const navigate = useNavigate();
  const catalog = useQuery<Catalog>('/meta');
  const [role, setRole] = useState<'FARMER' | 'BUYER'>('FARMER');
  const [form, setForm] = useState({ fullName: '', phone: '', password: '', county: 'Uasin Gishu', subCounty: '' });
  const [touched, setTouched] = useState(false);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const problems = {
    fullName: form.fullName.trim().length < 2 ? 'Enter your full name' : '',
    phone: looksLikePhone(form.phone) ? '' : 'Enter a Kenyan mobile number, like 0712 345 678',
    password: form.password.length < 8 ? 'Use at least 8 characters' : '',
    subCounty: role === 'FARMER' && form.subCounty.trim().length < 2 ? 'Enter your sub-county, like Chesumei' : '',
  };
  const valid = Object.values(problems).every((p) => !p);

  const action = useAction(async () => {
    const u = await register({
      fullName: form.fullName.trim(),
      phone: form.phone,
      password: form.password,
      role,
      ...(role === 'FARMER' ? { county: form.county, subCounty: form.subCounty.trim() } : {}),
    });
    navigate(homeFor(u.role), { replace: true });
  });

  if (user) return <Navigate to={homeFor(user.role)} replace />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (valid) void action.run();
  };

  return (
    <div className="stack" style={{ maxWidth: 560 }}>
      <div className="page-head">
        <h1 style={{ fontSize: '2.4rem' }}>{t('auth.create')}</h1>
        <p className="muted">It takes a minute. You can change nothing about prices or deals without your say-so.</p>
      </div>
      <form className="form" onSubmit={submit} noValidate>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="label" style={{ marginBottom: 8 }}>
            {t('auth.role')}
          </legend>
          <div className="choice">
            <label>
              <input type="radio" name="role" checked={role === 'FARMER'} onChange={() => setRole('FARMER')} />
              {t('auth.farmer')}
            </label>
            <label>
              <input type="radio" name="role" checked={role === 'BUYER'} onChange={() => setRole('BUYER')} />
              {t('auth.buyer')}
            </label>
          </div>
        </fieldset>
        <Field label={t('auth.fullName')} error={touched ? problems.fullName : ''}>
          {(id, d) => (
            <input
              id={id}
              className="input"
              autoComplete="name"
              aria-describedby={d}
              aria-invalid={touched && !!problems.fullName}
              value={form.fullName}
              onChange={set('fullName')}
            />
          )}
        </Field>
        <Field label={t('auth.phone')} hint="This is the number M-Pesa uses." error={touched ? problems.phone : ''}>
          {(id, d) => (
            <input
              id={id}
              className="input"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              aria-describedby={d}
              aria-invalid={touched && !!problems.phone}
              placeholder="0712 345 678"
              value={form.phone}
              onChange={set('phone')}
            />
          )}
        </Field>
        {role === 'FARMER' && (
          <div className="form-grid">
            <Field label={t('auth.county')}>
              {(id) => (
                <select id={id} className="select" value={form.county} onChange={set('county')}>
                  {(catalog.data?.counties ?? ['Uasin Gishu', 'Nandi']).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field label={t('auth.subCounty')} error={touched ? problems.subCounty : ''}>
              {(id, d) => (
                <input
                  id={id}
                  className="input"
                  aria-describedby={d}
                  aria-invalid={touched && !!problems.subCounty}
                  placeholder="Chesumei"
                  value={form.subCounty}
                  onChange={set('subCounty')}
                />
              )}
            </Field>
          </div>
        )}
        <Field label={t('auth.password')} hint="At least 8 characters." error={touched ? problems.password : ''}>
          {(id, d) => (
            <input
              id={id}
              className="input"
              type="password"
              autoComplete="new-password"
              aria-describedby={d}
              aria-invalid={touched && !!problems.password}
              value={form.password}
              onChange={set('password')}
            />
          )}
        </Field>
        <ErrorNotice error={action.error} />
        <button className="btn btn-block" type="submit" disabled={action.busy}>
          {t('auth.create')}
        </button>
      </form>
      <p>
        {t('auth.haveAccount')} <Link to="/signin">{t('auth.signIn')}</Link>
      </p>
    </div>
  );
}
