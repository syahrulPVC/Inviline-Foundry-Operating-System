import { useMemo, useState } from 'react';
import { ArrowRight, CircleCheck, Pencil, ShieldAlert, ShieldCheck } from 'lucide-react';
import { categoryLabel } from '../../data/categories.js';
import { useSession } from '../../hooks/useAuth.js';
import { useEntity, usePrefValue } from '../../hooks/useStore.js';
import { useI18n } from '../../i18n/index.jsx';
import { readReviews } from '../../services/cannibalService.js';
import { allowRelease, canManageRelease, PRICE_FIELDS, readPolicy, readRules, releaseGate, revokeRelease, saveFontPrices } from '../../services/releaseGate.js';
import { labelOf } from '../../services/sketchDefs.js';
import Dialog, { Field, inputCls } from '../Dialog.jsx';
import { useToast } from '../Toaster.jsx';
import { BADGE, Button, Card, cx } from '../ui.jsx';
import PriceInput from './PriceInput.jsx';

const TARGETS = {
  qc: (id) => ['catalog', id, 'glyphs'],
  tier: (id) => ['coverage', id],
  cannibal: (id) => ['cannibal', id],
  bundle: (id) => ['bundle', id],
  listing: (id) => ['listing', id],
};

/** Syarat sebelum kanal marketplace LIVE, tier hasil X-Ray, dan harga font ini. */
export default function ReleaseGateCard({ font, navigate }) {
  const { t, fmtDate, fmtDateTime } = useI18n();
  const toast = useToast();
  const manage = canManageRelease(useSession());
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const kits = useEntity('marketing_kits');
  const notes = useEntity('handover_notes');
  const policy = usePrefValue(readPolicy);
  const rules = usePrefValue(readRules);
  const reviews = usePrefValue(readReviews);
  const [dialog, setDialog] = useState(null);
  const gate = useMemo(() => releaseGate(font, null, { fonts, releases, kits, notes, policy, rules, reviews }), [font, fonts, releases, kits, notes, policy, rules, reviews]);
  const { tier, price, override, legacy, failed } = gate;
  const tierName = (id) => t(`guidelines.tier_${id}`);
  const tierText = tier.reason ? t(`gate.tier_${tier.reason}`, { count: tier.count }) : t('gate.tier_now', { tier: tierName(tier.tier), count: tier.count });
  const state = legacy ? [BADGE.muted, t('gate.legacy')] : override ? [BADGE.outline, t('gate.allowed')] : gate.open ? [BADGE.solid, t('gate.open')] : [BADGE.frame, t('gate.closed', { n: failed.length })];

  return (
    <Card
      title={t('gate.title')}
      icon={gate.open ? ShieldCheck : ShieldAlert}
      actions={<span className={cx('rounded px-2 py-0.5 text-[11px]', state[0])}>{state[1]}</span>}
    >
      <p className="mb-3 text-xs text-ink-3">{legacy ? t('gate.legacy_hint', { date: fmtDate(policy.applies_from) }) : t('gate.hint')}</p>
      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          <ul className="divide-y divide-line-soft rounded-lg ring-1 ring-line">
            {gate.items.map(({ id, ok, params }) => (
              <li key={id} className="flex items-start gap-2.5 px-3 py-2 text-[13px]">
                {ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-300" aria-label="OK" /> : <ShieldAlert className="mt-0.5 size-4 shrink-0 text-rose-300" aria-label="!" />}
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{t(`gate.item_${id}`, { tier: tierName(policy.min_tier) })}</p>
                  {!ok && <p className="text-xs text-ink-3">{t(`gate.state_${id}`, { ...params, tier: tierText })}</p>}
                </div>
                {!ok && TARGETS[id] && (
                  <button type="button" onClick={() => navigate(...TARGETS[id](font.id))} className="flex shrink-0 cursor-pointer items-center gap-1 text-xs text-ink-3 hover:text-ink">
                    {t('gate.fix')} <ArrowRight className="size-3" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
            {!gate.items.length && <li className="px-3 py-2 text-[13px] text-ink-3">{t('gate.no_checks')}</li>}
          </ul>
          {override && !legacy && <p className="mt-2 text-xs break-words text-ink-2">{t('gate.allowed_by', { by: override.by || '—', when: fmtDateTime(override.at), reason: override.reason })}</p>}
          {manage && !legacy && (override || failed.length > 0) && (
            <Button
              size="sm"
              className="mt-3"
              onClick={() => (override ? revokeRelease(font.id, t('gate.note_revoke')) : setDialog('allow'))}
            >
              {t(override ? 'gate.revoke' : 'gate.allow')}
            </Button>
          )}
        </div>
        <div className="min-w-0 space-y-3">
          <div className="text-xs text-ink-3">
            <p className="text-[13px] font-semibold text-ink">{tierText}</p>
            {tier.next && <NextTier next={tier.next} tierName={tierName} />}
            {!['NO_RULES', 'NO_CATEGORY'].includes(tier.reason) && <p className="mt-1">{t('gate.category_note', { category: categoryLabel(font.category, t) })}</p>}
          </div>
          {price && (
            <div>
              <p className="mb-1.5 text-xs font-medium text-ink-2">{t('gate.prices')}</p>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
                {PRICE_FIELDS.map((k) => (
                  <div key={k} className={cx('flex items-baseline justify-between gap-2', k === 'family' && !price.family && 'opacity-60')}>
                    <dt className="text-ink-3">{t(`gate.price_${k}`)}</dt>
                    <dd className="font-mono font-semibold text-ink tabular-nums">${price.prices[k]}{price.custom.includes(k) && '*'}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-1.5 text-[11px] text-ink-4">
                {price.custom.length ? `* ${t('gate.price_custom_by', { by: font.pricing?.by || '—' })}` : t('gate.price_from_tier')} {t('gate.family_note', { n: policy.family_min })}
              </p>
            </div>
          )}
          {manage && price && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setDialog('price')}><Pencil className="size-3.5" aria-hidden="true" /> {t('gate.edit_price')}</Button>
              {font.pricing && <Button size="sm" variant="ghost" onClick={() => { saveFontPrices(font.id, null); toast(t('gate.price_saved'), 'success'); }}>{t('gate.reset_price')}</Button>}
            </div>
          )}
        </div>
      </div>
      {dialog === 'allow' && <AllowDialog font={font} onClose={() => setDialog(null)} />}
      {dialog === 'price' && <PriceDialog font={font} prices={price.prices} onClose={() => setDialog(null)} />}
    </Card>
  );
}

function NextTier({ next, tierName }) {
  const { t } = useI18n();
  const tier = tierName(next.tier);
  const list = (ids) => ids.map(labelOf).join(', ');
  return (
    <>
      {next.short > 0 && <p className="mt-1">{t('gate.next_short', { tier, n: next.short })}</p>}
      {next.missing.length > 0 && <p className="mt-1">{t('gate.next_missing', { tier, list: list(next.missing) })}</p>}
      {next.unknown.length > 0 && <p className="mt-1">{t('gate.next_unknown', { tier, list: list(next.unknown) })}</p>}
    </>
  );
}

/** Formulir dialog bersama: simpan sinkron, galat tampil di dalam dialog. */
function GateForm({ title, onClose, onSave, children }) {
  const { t, tError } = useI18n();
  const [error, setError] = useState(null);
  const submit = (e) => {
    e.preventDefault();
    try {
      onSave();
      onClose();
    } catch (err) {
      setError(tError(err));
    }
  };
  return (
    <Dialog open onClose={onClose} title={title}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {children}
        {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit">{t('common.save')}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function AllowDialog({ font, onClose }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  return (
    <GateForm title={t('gate.allow_title')} onClose={onClose} onSave={() => allowRelease(font.id, reason, t('gate.note_allow', { reason: reason.trim() }))}>
      <Field label={t('gate.reason')} hint={t('gate.allow_hint')}>
        <textarea autoFocus rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={cx(inputCls, 'h-auto py-1.5')} />
      </Field>
    </GateForm>
  );
}

function PriceDialog({ font, prices, onClose }) {
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState(prices);
  return (
    <GateForm title={`${t('gate.edit_price')} · ${font.name}`} onClose={onClose} onSave={() => { saveFontPrices(font.id, form); toast(t('gate.price_saved'), 'success'); }}>
      <div className="grid grid-cols-2 gap-3">
        {PRICE_FIELDS.map((k) => (
          <Field key={k} label={`${t(`gate.price_${k}`)} (USD)`}>
            <PriceInput value={form[k]} onChange={(v) => setForm((f) => ({ ...f, [k]: v }))} />
          </Field>
        ))}
      </div>
    </GateForm>
  );
}
