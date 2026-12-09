import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ErrorNotice, Field, UnitInput } from '../components/ui';
import { post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAction, useQuery, useToast } from '../lib/hooks';
import { useT } from '../lib/i18n';
import type { Catalog, Farm, Listing } from '../lib/types';
import { usePageMeta } from '../lib/seo';

const positive = (v: string) => /^\d+(\.\d{1,3})?$/.test(v) && Number(v) > 0;

export function Sell() {
  usePageMeta({ title: 'List your produce | AgriLink', noindex: true });
  const { user } = useAuth();
  const { t } = useT();
  const navigate = useNavigate();
  const toast = useToast();
  const catalog = useQuery<Catalog>('/meta');
  const farms = useQuery<Farm[]>('/farms');

  const [form, setForm] = useState({
    crop: '',
    grade: 'A',
    quantityKg: '',
    pricePerKg: '',
    county: user?.county ?? 'Uasin Gishu',
    subCounty: user?.subCounty ?? '',
    farmId: '',
    harvestDate: '',
    description: '',
  });
  const [touched, setTouched] = useState(false);
  const [newFarm, setNewFarm] = useState<{ name: string; areaAcres: string } | null>(null);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const problems = {
    crop: form.crop ? '' : 'Choose what you are selling',
    quantityKg: positive(form.quantityKg) ? '' : 'Enter how many kg you have',
    pricePerKg: positive(form.pricePerKg) ? '' : 'Enter your price per kg',
    subCounty: form.subCounty.trim().length >= 2 ? '' : 'Enter your sub-county',
  };
  const valid = Object.values(problems).every((p) => !p);

  const addFarm = useAction(async () => {
    if (!newFarm || newFarm.name.trim().length < 2) throw new Error('Give the farm a name');
    const farm = await post<Farm>('/farms', {
      name: newFarm.name.trim(),
      county: form.county,
      subCounty: form.subCounty.trim(),
      ...(positive(newFarm.areaAcres) ? { areaAcres: newFarm.areaAcres } : {}),
    });
    farms.reload();
    setForm((f) => ({ ...f, farmId: farm.id }));
    setNewFarm(null);
    toast('Farm added');
  });

  const publish = useAction(async () => {
    const listing = await post<Listing>('/listings', {
      crop: form.crop,
      grade: form.grade,
      quantityKg: form.quantityKg,
      pricePerKg: form.pricePerKg,
      county: form.county,
      subCounty: form.subCounty.trim(),
      ...(form.farmId ? { farmId: form.farmId } : {}),
      ...(form.harvestDate ? { harvestDate: form.harvestDate } : {}),
      ...(form.description.trim() ? { description: form.description.trim() } : {}),
    });
    toast('Your produce is listed');
    navigate(`/listings/${listing.id}`);
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (valid) void publish.run();
  };

  return (
    <div className="stack">
      <div className="page-head">
        <h1 style={{ fontSize: '2.4rem' }}>{t('nav.sell')}</h1>
        <p className="muted">Buyers will see this straight away and can send you offers. You decide which to accept.</p>
      </div>
      <form className="form" onSubmit={submit} noValidate>
        <div className="form-grid">
          <Field label="What are you selling?" error={touched ? problems.crop : ''}>
            {(id, d) => (
              <select
                id={id}
                className="select"
                aria-describedby={d}
                aria-invalid={touched && !!problems.crop}
                value={form.crop}
                onChange={set('crop')}
              >
                <option value="">Choose a crop</option>
                {catalog.data?.crops.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Grade" hint="A is the best quality.">
            {(id) => (
              <select id={id} className="select" value={form.grade} onChange={set('grade')}>
                {(catalog.data?.grades ?? ['A', 'B', 'C']).map((g) => (
                  <option key={g} value={g}>
                    Grade {g}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="How much do you have?" error={touched ? problems.quantityKg : ''}>
            {(id, d) => (
              <UnitInput
                id={id}
                unit="kg"
                inputMode="decimal"
                aria-describedby={d}
                aria-invalid={touched && !!problems.quantityKg}
                value={form.quantityKg}
                onChange={(e) => setForm((f) => ({ ...f, quantityKg: e.target.value.replace(/[^\d.]/g, '') }))}
              />
            )}
          </Field>
          <Field label="Your price per kg" error={touched ? problems.pricePerKg : ''}>
            {(id, d) => (
              <UnitInput
                id={id}
                unit="KES"
                inputMode="decimal"
                aria-describedby={d}
                aria-invalid={touched && !!problems.pricePerKg}
                value={form.pricePerKg}
                onChange={(e) => setForm((f) => ({ ...f, pricePerKg: e.target.value.replace(/[^\d.]/g, '') }))}
              />
            )}
          </Field>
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
                value={form.subCounty}
                onChange={set('subCounty')}
              />
            )}
          </Field>
        </div>

        <Field label="Farm (optional)" hint="Link this produce to one of your farms.">
          {(id) => (
            <div className="row">
              <select id={id} className="select grow" value={form.farmId} onChange={set('farmId')}>
                <option value="">No farm selected</option>
                {farms.data?.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}, {f.subCounty}
                  </option>
                ))}
              </select>
              {!newFarm && (
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => setNewFarm({ name: '', areaAcres: '' })}>
                  Add a farm
                </button>
              )}
            </div>
          )}
        </Field>
        {newFarm && (
          <div className="panel-flat stack">
            <Field label="Farm name">
              {(id) => (
                <input id={id} className="input" value={newFarm.name} onChange={(e) => setNewFarm({ ...newFarm, name: e.target.value })} />
              )}
            </Field>
            <Field label="Size (optional)">
              {(id) => (
                <UnitInput
                  id={id}
                  unit="acres"
                  inputMode="decimal"
                  value={newFarm.areaAcres}
                  onChange={(e) => setNewFarm({ ...newFarm, areaAcres: e.target.value.replace(/[^\d.]/g, '') })}
                />
              )}
            </Field>
            <ErrorNotice error={addFarm.error} />
            <div className="row">
              <button type="button" className="btn btn-sm" disabled={addFarm.busy} onClick={() => void addFarm.run()}>
                Save farm
              </button>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => setNewFarm(null)}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}

        <Field label="Harvest date (optional)">
          {(id) => <input id={id} className="input" type="date" value={form.harvestDate} onChange={set('harvestDate')} />}
        </Field>
        <Field label="Anything buyers should know? (optional)" hint="For example how it is packed, or when it can be collected.">
          {(id) => <textarea id={id} className="textarea" maxLength={500} value={form.description} onChange={set('description')} />}
        </Field>
        <ErrorNotice error={publish.error} />
        <div className="row">
          <button className="btn" type="submit" disabled={publish.busy}>
            List my produce
          </button>
          <Link className="btn btn-quiet" to="/my/listings">
            {t('common.cancel')}
          </Link>
        </div>
      </form>
    </div>
  );
}
