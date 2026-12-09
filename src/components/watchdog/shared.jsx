import { useRef, useState } from 'react';
import { ShieldCheck, ShieldAlert, ShieldX } from 'lucide-react';
import { cx } from '../ui.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { THRESHOLDS } from '../../services/fontWatchdog.js';

export const VERDICT_META = {
  LOW: { cls: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/30', bar: 'bg-emerald-400', icon: ShieldCheck, key: 'watchdog.verdict_LOW' },
  REVIEW: { cls: 'bg-amber-500/10 text-amber-200 ring-amber-500/30', bar: 'bg-amber-400', icon: ShieldAlert, key: 'watchdog.verdict_REVIEW' },
  HIGH: { cls: 'bg-rose-500/10 text-rose-300 ring-rose-500/30', bar: 'bg-rose-500', icon: ShieldX, key: 'watchdog.verdict_HIGH' },
};

export function VerdictBadge({ verdict, className }) {
  const { t } = useI18n();
  const m = VERDICT_META[verdict] ?? VERDICT_META.LOW;
  const Icon = m.icon;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ring-1 ring-inset', m.cls, className)}>
      <Icon className="size-3" aria-hidden="true" />
      {t(m.key)}
    </span>
  );
}

/** Bar persentase dengan penanda ambang 45% / 75%. */
export function ScoreBar({ value, verdict, className }) {
  const m = VERDICT_META[verdict] ?? VERDICT_META.LOW;
  return (
    <div className={cx('relative h-1.5 w-full overflow-hidden rounded-full bg-forge ring-1 ring-line', className)} role="presentation">
      <div className={cx('h-full rounded-full transition-[width] duration-200', m.bar)} style={{ width: `${Math.max(2, Math.min(100, value))}%` }} />
      <span className="absolute inset-y-0 w-px bg-line-bright" style={{ left: `${THRESHOLDS.review}%` }} />
      <span className="absolute inset-y-0 w-px bg-line-bright" style={{ left: `${THRESHOLDS.high}%` }} />
    </div>
  );
}

/** Mini meter komponen skor (visual, metrik, dst). Nilai 0..1 atau null. */
export function SubScore({ label, value }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[10px] uppercase tracking-wider text-ink-4">{label}</span>
        <span className="font-mono text-[11px] tabular-nums text-ink-2">{value == null ? '—' : `${Math.round(value * 100)}%`}</span>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-forge">
        <div className="h-full rounded-full bg-steel-4" style={{ width: `${value == null ? 0 : Math.round(value * 100)}%` }} />
      </div>
    </div>
  );
}

/** Area unggah dengan drag-and-drop + klik/keyboard. */
export function Dropzone({ accept, onFile, icon: Icon, title, hint, busy = false, compact = false }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const pick = () => !busy && input.current?.click();
  return (
    <div
      role="button"
      tabIndex={0}
      aria-disabled={busy}
      onClick={pick}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick())}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f && !busy) onFile(f);
      }}
      className={cx(
        'group flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed text-center transition-colors duration-180',
        compact ? 'px-4 py-5' : 'px-6 py-10',
        over ? 'border-lime-400 bg-lime-400/5' : 'border-line-strong bg-panel-2/50 hover:border-line-bright hover:bg-panel-2',
        busy && 'cursor-wait opacity-70',
      )}
    >
      {Icon && <Icon className={cx('mb-3 size-8', over ? 'text-lime-400' : 'text-steel-4 group-hover:text-ink-3')} aria-hidden="true" />}
      <p className="text-sm font-medium text-ink-2">{title}</p>
      {hint && <p className="mt-1 max-w-md text-xs text-ink-3">{hint}</p>}
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
    </div>
  );
}

export function SourceBadge({ source }) {
  const { t } = useI18n();
  return source === 'FILE' ? (
    <span className="rounded bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300 ring-1 ring-inset ring-sky-500/30">{t('watchdog.source_file')}</span>
  ) : (
    <span className="rounded bg-steel px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-3 ring-1 ring-inset ring-line-strong" title={t('watchdog.source_proxy_hint')}>
      {t('watchdog.source_proxy')}
    </span>
  );
}

/** Daftar alasan kemiripan (kode → kamus watchdog.reason_*). */
export function ReasonList({ reasons }) {
  const { t } = useI18n();
  if (!reasons?.length) return null;
  return (
    <ul className="space-y-0.5 text-xs text-ink-3">
      {reasons.map((r, i) => (
        <li key={i} className="flex gap-1.5">
          <span className={cx('mt-1.5 size-1 shrink-0 rounded-full', r.code === 'proxy' ? 'bg-steel-4' : 'bg-lime-400')} aria-hidden="true" />
          <span className="min-w-0">{t(`watchdog.reason_${r.code}`, r.params)}</span>
        </li>
      ))}
    </ul>
  );
}

export function KV({ label, children, mono = false }) {
  return (
    <div className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-3 border-b border-line-soft py-1.5 last:border-0">
      <dt className="text-xs text-ink-4">{label}</dt>
      <dd className={cx('min-w-0 break-words text-xs text-ink-2', mono && 'font-mono')}>{children ?? <span className="text-ink-4">—</span>}</dd>
    </div>
  );
}
