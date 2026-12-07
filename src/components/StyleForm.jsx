import { useState } from 'react';
import styleStandards from '../data/styleStandards.json';
import { useI18n } from '../i18n/index.jsx';
import { inferStyleFromName } from '../services/catalogService.js';
import { Button } from './ui.jsx';
import { Field, inputCls } from './Dialog.jsx';

/**
 * Form style (nama, weight, width, italic, tag, variable). Dipakai untuk
 * override hasil deteksi dan untuk menambah style manual.
 */
export default function StyleForm({ initial, onSubmit, onCancel, submitLabel, compact = false }) {
  const { t } = useI18n();
  const [v, setV] = useState(() => ({
    name: initial?.name ?? '',
    weight: initial?.weight ?? 400,
    italic: Boolean(initial?.italic),
    width: initial?.width ?? 'Normal',
    tags: (initial?.tags ?? []).join(', '),
    is_variable: Boolean(initial?.is_variable),
  }));
  const [error, setError] = useState(null);
  const set = (patch) => setV((x) => ({ ...x, ...patch }));

  function applyPreset(name) {
    const inf = inferStyleFromName(name);
    set({ name, weight: inf.weight, italic: inf.italic, width: inf.width, is_variable: inf.is_variable, tags: inf.tags.join(', ') });
  }

  function submit(e) {
    e.preventDefault();
    try {
      setError(null);
      onSubmit({
        name: v.name.trim(),
        weight: Number(v.weight),
        italic: v.italic,
        width: v.width,
        is_variable: v.is_variable,
        tags: v.tags
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
      });
    } catch (err) {
      setError(err);
    }
  }

  const listId = `style-presets-${initial?.id ?? 'new'}`;
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className={compact ? 'grid grid-cols-2 gap-2 md:grid-cols-5' : 'grid grid-cols-2 gap-3'}>
        <Field label={t('style.name')} className={compact ? 'col-span-2' : 'col-span-2'} error={error ? t(`errors.${error.code}`, error.params) : null}>
          <input list={listId} value={v.name} onChange={(e) => set({ name: e.target.value })} onBlur={(e) => !initial && e.target.value && applyPreset(e.target.value)} className={inputCls} required />
          <datalist id={listId}>
            {styleStandards.presetStyles.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </Field>
        <Field label={t('style.weight')}>
          <select value={v.weight} onChange={(e) => set({ weight: e.target.value })} className={inputCls}>
            {styleStandards.weights.map((w) => (
              <option key={w.value} value={w.value}>
                {w.value} · {w.name}
              </option>
            ))}
            {!styleStandards.weights.some((w) => w.value === Number(v.weight)) && <option value={v.weight}>{v.weight}</option>}
          </select>
        </Field>
        <Field label={t('style.width')}>
          <select value={v.width} onChange={(e) => set({ width: e.target.value })} className={inputCls}>
            {styleStandards.widths.map((w) => (
              <option key={w.value} value={w.name}>
                {w.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('style.tags')} hint={compact ? null : t('style.tags_hint')} className={compact ? '' : 'col-span-2'}>
          <input value={v.tags} onChange={(e) => set({ tags: e.target.value })} placeholder="Outline, Rounded" className={inputCls} />
        </Field>
      </div>
      {!compact && (
        <div className="flex flex-wrap gap-1">
          {styleStandards.presetStyles.map((p) => (
            <button key={p} type="button" onClick={() => applyPreset(p)} className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-600 hover:bg-zinc-200">
              {p}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={v.italic} onChange={(e) => set({ italic: e.target.checked })} className="accent-zinc-900" /> {t('style.italic')}
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={v.is_variable} onChange={(e) => set({ is_variable: e.target.checked })} className="accent-zinc-900" /> {t('style.variable')}
        </label>
        <div className="ml-auto flex gap-2">
          {onCancel && (
            <Button size="sm" variant="ghost" onClick={onCancel}>
              {t('common.cancel')}
            </Button>
          )}
          <Button size="sm" variant="primary" type="submit">
            {submitLabel ?? t('common.save')}
          </Button>
        </div>
      </div>
    </form>
  );
}
