import { useState } from 'react';
import { CircleCheck, CircleDollarSign, Pencil } from 'lucide-react';
import { useSession } from '../../hooks/useAuth.js';
import { usePrefValue } from '../../hooks/useStore.js';
import { useI18n } from '../../i18n/index.jsx';
import { canManageRelease, GATE_ITEMS, LICENSE_FIELDS, PRICE_FIELDS, readPolicy, savePolicy } from '../../services/releaseGate.js';
import { TIERS } from '../../services/sketchDefs.js';
import Dialog, { Field, inputCls } from '../Dialog.jsx';
import { useToast } from '../Toaster.jsx';
import { Button, Card } from '../ui.jsx';
import PriceInput from './PriceInput.jsx';

/** Harga per tier & syarat rilis untuk semua font; Lead/Admin bisa mengubahnya. */
export default function ReleasePolicyCard() {
  const { t, fmtDate, fmtDateTime } = useI18n();
  const manage = canManageRelease(useSession());
  const policy = usePrefValue(readPolicy);
  const [editing, setEditing] = useState(false);
  const active = GATE_ITEMS.filter((k) => policy.checks[k]);

  return (
    <Card
      title={t('gate.policy_title')}
      icon={CircleDollarSign}
      actions={manage && <Button size="sm" onClick={() => setEditing(true)}><Pencil className="size-3.5" aria-hidden="true" /> {t('gate.policy_edit')}</Button>}
    >
      <p className="mb-3 text-[13px] text-ink-3">{t('gate.policy_hint')}</p>
      <PriceTable policy={policy} cell={(tier, k) => <span className="font-mono text-ink tabular-nums">${policy.prices[tier][k]}</span>} />
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <section>
          <h4 className="mb-1.5 text-xs font-medium text-ink-2">{t('gate.licenses')}</h4>
          <dl className="space-y-1 text-[13px]">
            {LICENSE_FIELDS.map((k) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-ink-3">{t(`gate.license_${k}`)}</dt>
                <dd className="font-mono text-ink tabular-nums">${policy.licenses[k]}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section>
          <h4 className="mb-1.5 text-xs font-medium text-ink-2">{t('gate.checks')}</h4>
          <ul className="space-y-1 text-[13px] text-ink">
            {active.map((k) => (
              <li key={k} className="flex items-center gap-2">
                <CircleCheck className="size-3.5 shrink-0 text-ink-4" aria-hidden="true" /> {t(`gate.item_${k}`, { tier: t(`guidelines.tier_${policy.min_tier}`) })}
              </li>
            ))}
            {!active.length && <li className="text-ink-3">{t('gate.no_checks')}</li>}
          </ul>
          <p className="mt-2 text-xs text-ink-3">{t('gate.applies_from')} {fmtDate(policy.applies_from)}.</p>
        </section>
      </div>
      {policy.updated_at && <p className="mt-4 text-[11px] text-ink-4">{t('gate.updated', { when: fmtDateTime(policy.updated_at), by: policy.updated_by || '—' })}</p>}
      {editing && <PolicyDialog policy={policy} onClose={() => setEditing(false)} />}
    </Card>
  );
}

function PriceTable({ policy, cell }) {
  const { t } = useI18n();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] text-left text-[13px]">
        <thead className="text-xs text-ink-3">
          <tr>
            <th className="py-1.5 pr-3 font-medium">{t('gate.col_tier')}</th>
            {PRICE_FIELDS.map((k) => (
              <th key={k} className="px-2 py-1.5 font-medium">{k === 'family' ? t('gate.family_col', { n: policy.family_min }) : t(`gate.price_${k}`)}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">
          {TIERS.map((tier) => (
            <tr key={tier}>
              <th scope="row" className="py-1.5 pr-3 font-medium text-ink">{t(`guidelines.tier_${tier}`)}</th>
              {PRICE_FIELDS.map((k) => <td key={k} className="px-2 py-1.5">{cell(tier, k)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PolicyDialog({ policy, onClose }) {
  const { t, tError } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState(policy);
  const [error, setError] = useState(null);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const tierName = (id) => t(`guidelines.tier_${id}`);

  const save = (e) => {
    e.preventDefault();
    try {
      savePolicy(form);
      toast(t('gate.policy_saved'), 'success');
      onClose();
    } catch (err) {
      setError(tError(err));
    }
  };

  return (
    <Dialog open onClose={onClose} title={t('gate.policy_title')} size="lg">
      <form onSubmit={save} noValidate className="space-y-5">
        <PriceTable
          policy={form}
          cell={(tier, k) => (
            <PriceInput
              aria-label={`${tierName(tier)} · ${t(`gate.price_${k}`)}`}
              value={form.prices[tier][k]}
              onChange={(v) => setForm((f) => ({ ...f, prices: { ...f.prices, [tier]: { ...f.prices[tier], [k]: v } } }))}
            />
          )}
        />
        <fieldset>
          <legend className="mb-2 text-xs font-medium text-ink-2">{t('gate.licenses')}</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {LICENSE_FIELDS.map((k) => (
              <Field key={k} label={t(`gate.license_${k}`)}>
                <PriceInput value={form.licenses[k]} onChange={(v) => setForm((f) => ({ ...f, licenses: { ...f.licenses, [k]: v } }))} />
              </Field>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-xs font-medium text-ink-2">{t('gate.checks')}</legend>
          <div className="grid gap-2 text-[13px] text-ink-2 sm:grid-cols-2">
            {GATE_ITEMS.map((k) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" checked={form.checks[k]} onChange={(e) => setForm((f) => ({ ...f, checks: { ...f.checks, [k]: e.target.checked } }))} />
                {t(`gate.item_${k}`, { tier: tierName(form.min_tier) })}
              </label>
            ))}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.lock_scheduled} onChange={(e) => set({ lock_scheduled: e.target.checked })} />
              {t('gate.lock_scheduled')}
            </label>
          </div>
        </fieldset>
        <div className="grid items-end gap-3 sm:grid-cols-3">
          <Field label={t('gate.min_tier')}>
            <select value={form.min_tier} onChange={(e) => set({ min_tier: e.target.value })} className={inputCls}>
              {TIERS.map((x) => <option key={x} value={x}>{tierName(x)}</option>)}
            </select>
          </Field>
          <Field label={t('gate.applies_from')}>
            <input type="date" value={form.applies_from} onChange={(e) => set({ applies_from: e.target.value })} className={inputCls} />
          </Field>
          <Field label={t('gate.family_min')}>
            <input type="number" min={2} step={1} value={form.family_min ?? ''} onChange={(e) => set({ family_min: e.target.value === '' ? null : Number(e.target.value) })} className={inputCls} />
          </Field>
        </div>
        {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit">{t('common.save')}</Button>
        </div>
      </form>
    </Dialog>
  );
}
