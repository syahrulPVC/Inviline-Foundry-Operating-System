import { STAGE_STATUS } from '../data/schema.js';
import { useI18n } from '../i18n/index.jsx';

export const STAGE_META = {
  DRAFT: { cls: 'bg-zinc-100 text-zinc-700 ring-zinc-300', dot: 'bg-zinc-400' },
  QC_PASSED: { cls: 'bg-sky-50 text-sky-700 ring-sky-200', dot: 'bg-sky-500' },
  NEEDS_FIX: { cls: 'bg-rose-50 text-rose-700 ring-rose-200', dot: 'bg-rose-500' },
  READY_FOR_MARKETING: { cls: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500' },
  PUBLISHED: { cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-500' },
};

export const HEALTH_META = {
  LAUNCHED: 'bg-emerald-100 text-emerald-800',
  OVERDUE: 'bg-rose-600 text-white',
  BLOCKED: 'bg-rose-100 text-rose-800',
  AT_RISK: 'bg-amber-100 text-amber-800',
  ON_TRACK: 'bg-sky-100 text-sky-800',
  NO_DATE: 'bg-zinc-100 text-zinc-500',
};

export const CHANNEL_STATUS_META = {
  NOT_STARTED: 'bg-zinc-100 text-zinc-600',
  IN_PROGRESS: 'bg-sky-100 text-sky-800',
  SCHEDULED: 'bg-violet-100 text-violet-800',
  LIVE: 'bg-emerald-100 text-emerald-800',
  PAUSED: 'bg-amber-100 text-amber-800',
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
  const m = STAGE_META[status] ?? STAGE_META.DRAFT;
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset whitespace-nowrap', m.cls, className)}>
      <span className={cx('size-1.5 rounded-full', m.dot)} />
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
      className={cx('rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs font-medium', className)}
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
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap', HEALTH_META[health] ?? HEALTH_META.NO_DATE)}>
      {t(`health.${health}`)}
      {days != null && health !== 'LAUNCHED' && <span className="font-mono font-normal opacity-80">{days >= 0 ? `D-${days}` : `D+${-days}`}</span>}
    </span>
  );
}

export function QcBadge({ status }) {
  const map = {
    PASS: 'bg-emerald-600 text-white',
    FAIL: 'bg-rose-600 text-white',
    PENDING: 'bg-zinc-200 text-zinc-600',
  };
  return <span className={cx('rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider', map[status] ?? map.PENDING)}>{status ?? 'PENDING'}</span>;
}

export function Card({ title, icon: Icon, actions, children, className, bodyClassName }) {
  return (
    <section className={cx('rounded-xl border border-zinc-200 bg-white shadow-sm', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-800">
            {Icon && <Icon className="size-4 text-zinc-400" />}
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
    primary: 'bg-zinc-900 text-white hover:bg-zinc-800 disabled:bg-zinc-400',
    accent: 'bg-lime-400 text-zinc-950 hover:bg-lime-300 disabled:opacity-50',
    secondary: 'bg-white text-zinc-700 ring-1 ring-inset ring-zinc-300 hover:bg-zinc-50 disabled:opacity-50',
    ghost: 'text-zinc-600 hover:bg-zinc-100 disabled:opacity-50',
    danger: 'bg-white text-rose-700 ring-1 ring-inset ring-rose-200 hover:bg-rose-50',
  };
  const sizes = { sm: 'h-7 px-2.5 text-xs gap-1.5', md: 'h-9 px-3.5 text-sm gap-2' };
  return (
    <button
      type="button"
      className={cx('inline-flex items-center justify-center rounded-lg font-medium transition-colors disabled:cursor-not-allowed', variants[variant], sizes[size], className)}
      {...props}
    >
      {children}
    </button>
  );
}

export function PageHeader({ index, title, subtitle, actions }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-200 bg-white px-8 py-5">
      <div>
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-zinc-400">{t('common.module', { n: index })}</p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-zinc-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function PhaseBadge({ phase }) {
  const { t } = useI18n();
  return <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-violet-700">{t('common.phase', { n: phase })}</span>;
}

export function Empty({ icon: Icon, title, children }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-300 bg-zinc-50/50 px-6 py-10 text-center">
      {Icon && <Icon className="mb-3 size-8 text-zinc-300" />}
      <p className="text-sm font-medium text-zinc-700">{title}</p>
      {children && <div className="mt-1 max-w-md text-xs text-zinc-500">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone = 'zinc' }) {
  const tones = { zinc: 'text-zinc-900', rose: 'text-rose-600', emerald: 'text-emerald-600', amber: 'text-amber-600', sky: 'text-sky-600' };
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium text-zinc-500">{label}</p>
      <p className={cx('mt-1 text-2xl font-semibold tabular-nums tracking-tight', tones[tone])}>{value}</p>
      {hint && <p className="mt-1 text-[11px] text-zinc-400">{hint}</p>}
    </div>
  );
}

export const fmtBytes = (n) => (n == null ? '—' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
