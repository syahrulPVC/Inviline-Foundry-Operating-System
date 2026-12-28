import { STAGE_STATUS } from '../data/schema.js';
import { useI18n } from '../i18n/index.jsx';

/**
 * Badge kontras monokrom. Arti dibawa oleh bentuk, bukan warna:
 * solid = lolos · dashed = kurang/perlu perhatian · frame = gagal/tertahan · outline = berjalan · muted = belum.
 */
export const BADGE = {
  solid: 'border border-ink bg-ink font-bold text-forge',
  dashed: 'border border-dashed border-white/75 bg-transparent font-semibold text-ink',
  frame: 'border-2 border-ink bg-forge font-bold text-ink',
  outline: 'border border-white/45 bg-transparent font-medium text-ink',
  muted: 'border border-line-strong bg-transparent font-medium text-ink-3',
};

export const STAGE_META = {
  DRAFT: BADGE.muted,
  QC_PASSED: BADGE.solid,
  NEEDS_FIX: BADGE.frame,
  READY_FOR_MARKETING: BADGE.outline,
  PUBLISHED: BADGE.solid,
};

/** Isian bar distribusi stage (tangga abu-abu; arsir = perlu perbaikan). */
export const STAGE_BAR = {
  DRAFT: 'bg-steel-3',
  QC_PASSED: 'bg-sky-400',
  NEEDS_FIX: 'bg-rose-500',
  READY_FOR_MARKETING: 'bg-ink-2',
  PUBLISHED: 'bg-ink',
};

export const HEALTH_META = {
  LAUNCHED: BADGE.solid,
  OVERDUE: BADGE.frame,
  BLOCKED: BADGE.frame,
  AT_RISK: BADGE.dashed,
  ON_TRACK: BADGE.outline,
  NO_DATE: BADGE.muted,
};

export const CHANNEL_STATUS_META = {
  NOT_STARTED: 'bg-steel text-ink-2',
  IN_PROGRESS: 'bg-sky-500/15 text-sky-200',
  SCHEDULED: 'bg-violet-500/15 text-violet-200',
  LIVE: 'bg-emerald-500/15 text-emerald-200',
  PAUSED: 'bg-amber-500/15 text-amber-200',
};

export const CATEGORY_FALLBACK = {
  Display: '"Impact", "Haettenschweiler", "Arial Narrow Bold", "Arial Black", sans-serif',
  Script: '"Brush Script MT", "Segoe Script", "Snell Roundhand", cursive',
  Grunge: '"Rockwell Extra Bold", "Courier New", fantasy',
  Sans: 'ui-sans-serif, system-ui, "Helvetica Neue", Arial, sans-serif',
  Serif: 'ui-serif, Georgia, "Times New Roman", serif',
  'Slab Serif': '"Rockwell", "Roboto Slab", "Courier New", serif',
  Brush: '"Brush Script MT", "Segoe Script", cursive',
  Handwritten: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive',
  Blackletter: '"Old English Text MT", "UnifrakturMaguntia", "Engravers MT", fantasy',
  Monospace: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace',
  Decorative: '"Papyrus", "Copperplate", "Rockwell Extra Bold", fantasy',
};

/** Font sistem pengganti untuk preview; kategori kustom memakai fallback Sans. */
export function categoryFallback(category) {
  return CATEGORY_FALLBACK[category] ?? CATEGORY_FALLBACK.Sans;
}

export function cx(...a) {
  return a.filter(Boolean).join(' ');
}

export function StageBadge({ status, className }) {
  const { t } = useI18n();
  return (
    <span className={cx('inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] whitespace-nowrap', STAGE_META[status] ?? STAGE_META.DRAFT, className)}>
      {t(`stage.${status ?? 'DRAFT'}`)}
    </span>
  );
}

export function StageSelect({ value, onChange, className }) {
  const { t } = useI18n();
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cx('rounded-md border border-line-strong bg-panel px-2 py-1 text-xs font-medium', className)}
    >
      {STAGE_STATUS.map((s) => (
        <option key={s} value={s}>
          {t(`stage.${s}`)}
        </option>
      ))}
    </select>
  );
}

export function HealthBadge({ health, days }) {
  const { t } = useI18n();
  return (
    <span className={cx('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] whitespace-nowrap', HEALTH_META[health] ?? HEALTH_META.NO_DATE)}>
      {t(`health.${health}`)}
      {days != null && health !== 'LAUNCHED' && <span className="font-mono font-normal opacity-80">{days >= 0 ? `D-${days}` : `D+${-days}`}</span>}
    </span>
  );
}

export function QcBadge({ status }) {
  const map = {
    PASS: BADGE.solid,
    FAIL: BADGE.frame,
    PENDING: BADGE.muted,
  };
  return <span className={cx('rounded px-1.5 py-0.5 font-mono text-[10px] tracking-wider', map[status] ?? map.PENDING)}>{status ?? 'PENDING'}</span>;
}

export function Card({ title, icon: Icon, actions, children, className, bodyClassName }) {
  return (
    <section className={cx('metal-panel min-w-0 rounded-xl border border-line bg-panel', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-line-soft px-4 py-3">
          <h3 className="flex min-w-0 items-center gap-2 font-display text-sm font-semibold tracking-tight text-ink">
            {Icon && <Icon className="size-4 shrink-0 text-ink-3" aria-hidden="true" />}
            {title}
          </h3>
          {actions}
        </header>
      )}
      <div className={cx('p-4', bodyClassName)}>{children}</div>
    </section>
  );
}

export function Button({ variant = 'secondary', size = 'md', className, children, ...props }) {
  const variants = {
    primary: 'bg-chrome text-forge hover:bg-chrome-hover disabled:bg-steel-4',
    accent: 'bg-lime-400 text-forge hover:bg-lime-300 disabled:opacity-50',
    secondary: 'bg-steel text-ink-2 ring-1 ring-inset ring-line-strong shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] hover:bg-steel-2 hover:text-ink disabled:opacity-50',
    ghost: 'text-ink-2 hover:bg-steel hover:text-ink disabled:opacity-50',
    danger: 'bg-steel text-rose-300 ring-1 ring-inset ring-rose-500/30 hover:bg-rose-500/15',
  };
  const sizes = { sm: 'h-7 px-2.5 text-xs gap-1.5', md: 'h-9 px-3.5 text-sm gap-2' };
  return (
    <button
      type="button"
      className={cx('holo-btn inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg font-medium whitespace-nowrap transition-colors duration-180 disabled:cursor-not-allowed', variants[variant], sizes[size], className)}
      {...props}
    >
      {children}
    </button>
  );
}

export function PageHeader({ index, title, subtitle, actions }) {
  const { t } = useI18n();
  return (
    <div data-holo-header className="holo-header flex flex-wrap items-end justify-between gap-4 border-b border-line px-8 py-5">
      <span data-holo-beam className="holo-beam" aria-hidden="true" />
      <div data-holo-title className="min-w-0">
        <p className="font-mono text-[11px] font-medium text-neon/80 tabular-nums">{t('common.module', { n: index })}</p>
        <h1 className="holo-title mt-1 font-display text-[1.6rem] leading-tight font-semibold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 max-w-[72ch] text-sm text-ink-3">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function PhaseBadge({ phase }) {
  const { t } = useI18n();
  return <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-violet-300">{t('common.phase', { n: phase })}</span>;
}

/**
 * Empty state seragam: ikon, judul, penjelasan singkat (children) dan aksi
 * opsional (mis. tombol "Buka Katalog" / "Reset filter").
 */
export function Empty({ icon: Icon, title, children, action }) {
  return (
    <div role="status" className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line-strong bg-panel-2/50 px-6 py-10 text-center">
      {Icon && <Icon className="mb-3 size-8 text-steel-4" aria-hidden="true" />}
      <p className="text-sm font-medium text-ink-2">{title}</p>
      {children && <div className="mt-1 max-w-md text-xs text-ink-3">{children}</div>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone = 'zinc', onClick }) {
  const tones = { zinc: 'text-ink', rose: 'text-rose-400', emerald: 'text-emerald-400', amber: 'text-amber-400', sky: 'text-sky-400' };
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag {...(onClick ? { type: 'button', onClick } : {})} className={cx('metal-panel min-w-0 rounded-xl border border-line bg-panel p-4', onClick && 'cursor-pointer text-left transition-colors duration-180 hover:border-line-bright')}>
      <p className="text-xs font-medium text-ink-3">{label}</p>
      <p className={cx('mt-1 font-display text-3xl font-semibold tabular-nums tracking-tight', tones[tone])}>{value}</p>
      {hint && <p className="mt-1 text-[11px] text-ink-4">{hint}</p>}
    </Tag>
  );
}

export const fmtBytes = (n) => (n == null ? '—' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
