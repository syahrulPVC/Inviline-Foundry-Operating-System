import { useState } from 'react';
import { useI18n } from '../../i18n/index.jsx';
import { updateGuideline } from '../../services/submissionService.js';
import { labelOf, SET_DEFS } from '../../services/sketchDefs.js';
import { demoLabel, demoSetsFor, demoSize, readDemo } from '../../services/demoStandard.js';
import Dialog from '../Dialog.jsx';
import { useToast } from '../Toaster.jsx';
import { Button, cx } from '../ui.jsx';
import { fieldCls, useSubmissionError } from './shared.jsx';

/** Edit satu aturan guidelines (Lead/Admin). Kategori & tier tetap. */
export default function RuleDialog({ rule, rules, onClose, onSaved }) {
  const { t } = useI18n();
  const toast = useToast();
  const errorText = useSubmissionError();
  const [min, setMin] = useState(String(rule.min_glyphs));
  const [required, setRequired] = useState(rule.required_sets);
  const [recommended, setRecommended] = useState(rule.recommended_sets);
  const [markets, setMarkets] = useState(rule.preview_spec?.markets ?? []);
  const [demo, setDemo] = useState(() => readDemo(rule));
  const [demoCount, setDemoCount] = useState(String(demo.glyphs));
  const [isDefault, setDefault] = useState(rule.is_default_target);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const setIds = [...new Set([...Object.keys(SET_DEFS), ...rules.flatMap((r) => [...r.required_sets, ...r.recommended_sets])])];
  const marketIds = [...new Set(rules.flatMap((r) => r.preview_spec?.markets ?? []))];

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const patch = { min_glyphs: Number(min), required_sets: required, recommended_sets: recommended, preview_spec: { ...rule.preview_spec, markets, demo: { glyphs: Number(demoCount), sets: demo.sets } }, is_default_target: isDefault };
      await updateGuideline(rule, patch, rules);
      toast(t('guidelines.saved'), 'success');
      onSaved();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={() => !busy && onClose()} title={`${labelOf(rule.category)} · ${t(`guidelines.tier_${rule.tier}`)}`} size="lg">
      <form onSubmit={save} className="space-y-5">
        <label className="block w-44 text-xs font-medium text-ink-2">
          {t('guidelines.min_label')}
          <input type="number" min={1} step={1} required className={`${fieldCls} mt-1.5`} value={min} onChange={(e) => setMin(e.target.value)} disabled={busy} />
        </label>
        {/* Satu set tidak perlu wajib sekaligus disarankan. */}
        <Chips title={t('guidelines.required')} ids={setIds} value={required} disabled={busy} onChange={(v) => { setRequired(v); setRecommended((r) => r.filter((x) => !v.includes(x))); }} />
        <Chips title={t('guidelines.recommended')} ids={setIds} value={recommended} disabled={busy} onChange={(v) => { setRecommended(v); setRequired((r) => r.filter((x) => !v.includes(x))); }} />
        <Chips title={t('guidelines.preview')} ids={marketIds} value={markets} disabled={busy} onChange={setMarkets} />
        <fieldset disabled={busy} className="space-y-3 rounded-lg p-3 ring-1 ring-line">
          <legend className="px-1 text-xs font-semibold text-ink">{t('guidelines.demo')}</legend>
          {/* Mengubah isi set ikut menghitung ulang jumlahnya; jumlah tetap bisa ditambah manual. */}
          <Chips title={t('guidelines.demo_included')} ids={[...new Set([...demoSetsFor(rule.category), ...demo.sets])]} value={demo.sets} label={demoLabel} onChange={(sets) => { setDemo({ sets }); if (demoSize(sets)) setDemoCount(String(demoSize(sets))); }} />
          <label className="block w-44 text-xs font-medium text-ink-2">
            {t('guidelines.demo_count')}
            <input type="number" min={1} step={1} required className={`${fieldCls} mt-1.5`} value={demoCount} onChange={(e) => setDemoCount(e.target.value)} />
          </label>
        </fieldset>
        <label className="flex items-center gap-2 text-[13px] text-ink-2">
          {/* Selalu ada satu target utama per kategori: dipindah dengan memilih tier lain, bukan dimatikan. */}
          <input type="checkbox" checked={isDefault} disabled={busy || rule.is_default_target} onChange={(e) => setDefault(e.target.checked)} />
          {t('guidelines.make_default')}
        </label>
        <p className="text-[12.5px] text-ink-3">{t('guidelines.edit_note')}</p>
        {error && <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-[13px] text-rose-200 ring-1 ring-rose-500/30">{errorText(error)}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="accent" disabled={busy}>{t('common.save')}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function Chips({ title, ids, value, onChange, disabled, label = labelOf }) {
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-1.5 text-xs font-medium text-ink-2">{title}</legend>
      <div className="flex flex-wrap gap-1.5">
        {ids.map((id) => {
          const on = value.includes(id);
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((x) => x !== id) : [...value, id])}
              className={cx('cursor-pointer rounded px-2 py-1 text-xs ring-1 transition-colors duration-180', on ? 'bg-lime-400/10 text-lime-300 ring-lime-400/40' : 'bg-field text-ink-3 ring-line hover:text-ink')}
            >
              {label(id)}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
