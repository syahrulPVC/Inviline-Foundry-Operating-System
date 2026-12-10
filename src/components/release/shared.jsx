import { useEffect, useRef, useState } from 'react';
import { Check, ClipboardCopy } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { cx } from '../ui.jsx';

/** Tombol salin cepat; ikon berubah jadi centang ±1,5 detik setelah berhasil. */
export function CopyButton({ text, label, className, disabled }) {
  const { t } = useI18n();
  const [state, setState] = useState('idle'); // idle | done | error
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const empty = disabled || !String(text ?? '').trim();
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('done');
    } catch {
      setState('error');
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 1500);
  }
  const shown = state === 'done' ? t('release.copied') : state === 'error' ? t('release.copy_failed') : (label ?? t('release.copy'));
  return (
    <button
      type="button"
      onClick={copy}
      disabled={empty}
      title={empty ? t('release.copy_empty') : shown}
      className={cx(
        'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors duration-180 disabled:cursor-not-allowed disabled:opacity-40',
        state === 'done' ? 'text-emerald-300' : state === 'error' ? 'text-rose-300' : 'text-ink-3 hover:bg-steel hover:text-ink',
        className,
      )}
    >
      {state === 'done' ? <Check className="size-3.5" aria-hidden="true" /> : <ClipboardCopy className="size-3.5" aria-hidden="true" />}
      <span aria-live="polite">{shown}</span>
    </button>
  );
}

const BAR_TONE = { lime: 'bg-lime-400', emerald: 'bg-emerald-400', amber: 'bg-amber-400', violet: 'bg-violet-400', steel: 'bg-steel-4' };

export function ProgressBar({ pct, tone, className, label }) {
  const auto = pct >= 100 ? 'emerald' : pct >= 50 ? 'lime' : pct > 0 ? 'amber' : 'steel';
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={label}
      className={cx('h-1.5 w-full overflow-hidden rounded-full bg-forge ring-1 ring-line-soft', className)}
    >
      <div className={cx('h-full rounded-full transition-[width] duration-180 ease-out', BAR_TONE[tone ?? auto])} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}

export const ASSET_STATUS_META = {
  NONE: 'bg-steel text-ink-3 ring-line-strong',
  DRAFT: 'bg-sky-500/10 text-sky-200 ring-sky-500/30',
  REVISION: 'bg-amber-500/10 text-amber-200 ring-amber-500/30',
  READY: 'bg-emerald-500/10 text-emerald-200 ring-emerald-500/30',
};

export const BUNDLE_STATE_META = {
  NOT_STARTED: 'bg-steel text-ink-3 ring-line-strong',
  IN_PROGRESS: 'bg-amber-500/10 text-amber-200 ring-amber-500/30',
  COMPLETE: 'bg-sky-500/10 text-sky-200 ring-sky-500/30',
  RELEASE_READY: 'bg-emerald-500/10 text-emerald-200 ring-emerald-500/30',
};

export function BundleStateBadge({ state, className }) {
  const { t } = useI18n();
  return (
    <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset', BUNDLE_STATE_META[state], className)}>
      {t(`bundle.state_${state}`)}
    </span>
  );
}

/** Pemilih font kompak (kode · nama) untuk header modul. */
export function FontPicker({ fonts, value, onChange, label }) {
  return (
    <select
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      title={label}
      className="h-9 max-w-[280px] min-w-0 cursor-pointer truncate rounded-lg border border-line-strong bg-field px-3 text-sm transition-colors duration-180 hover:border-line-bright"
    >
      {fonts.map((f) => (
        <option key={f.id} value={f.id}>
          {f.tracking_code} · {f.name}
        </option>
      ))}
    </select>
  );
}
