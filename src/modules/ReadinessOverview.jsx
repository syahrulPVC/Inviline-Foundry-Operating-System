import { useMemo, useState } from 'react';
import { Search, X, ArrowRight, Rocket, AlertOctagon, Hammer, ListChecks, LibraryBig, ChevronDown, ChevronUp, SearchX } from 'lucide-react';
import { useEntity, usePrefValue } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { readTrends } from '../services/trendService.js';
import { readReviews } from '../services/cannibalService.js';
import { analyzeReadiness, sortReadiness, READINESS_STATUS, SIGNAL_IDS, SORTS } from '../services/readinessService.js';
import { BADGE, PageHeader, Card, Empty, StageBadge, HealthBadge, Button, cx } from '../components/ui.jsx';
import QuickJump, { jumpTo } from '../components/QuickJump.jsx';
import { WorkspaceSyncButtons } from '../components/WorkspaceSync.jsx';

/**
 * Modul 14 — Foundry Readiness & Command Overview.
 * Satu layar untuk memantau kesiapan rilis semua font dari seluruh modul;
 * hanya membaca data (lihat readinessService). Setiap sinyal & langkah
 * membuka modul terkait dengan font yang sama langsung terpilih.
 */
const STATUS_META = {
  READY: { icon: Rocket, badge: 'bg-emerald-500/15 text-emerald-200 ring-emerald-500/30', bar: 'bg-emerald-400', text: 'text-emerald-300' },
  ATTENTION: { icon: AlertOctagon, badge: 'bg-rose-500/15 text-rose-200 ring-rose-500/30', bar: 'bg-rose-400', text: 'text-rose-300' },
  IN_PRODUCTION: { icon: Hammer, badge: 'bg-sky-500/15 text-sky-200 ring-sky-500/30', bar: 'bg-sky-400', text: 'text-sky-300' },
};
const TONE_DOT = { ok: 'bg-emerald-400', warn: 'bg-amber-400', bad: 'bg-forge ring-1 ring-ink', none: 'bg-steel-4' };
const SEVERITY_META = {
  critical: BADGE.frame,
  high: 'bg-rose-500/15 text-rose-200 ring-1 ring-inset ring-rose-500/30',
  medium: 'bg-amber-500/15 text-amber-200 ring-1 ring-inset ring-amber-500/30',
  low: 'bg-steel text-ink-3 ring-1 ring-inset ring-line-strong',
};
const STEP_LIMIT = 3;

export default function ReadinessOverview({ navigate }) {
  const { t } = useI18n();
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const kits = useEntity('marketing_kits');
  const notes = useEntity('handover_notes');
  const trends = usePrefValue(readTrends);
  const reviews = usePrefValue(readReviews);
  const rows = useMemo(() => analyzeReadiness({ fonts, releases, kits, notes, trends, reviews }), [fonts, releases, kits, notes, trends, reviews]);

  const [q, setQ] = useState('');
  const [status, setStatus] = useState('ALL');
  const [sort, setSort] = useState('priority');

  const counts = Object.fromEntries(READINESS_STATUS.map((s) => [s, rows.filter((r) => r.status === s).length]));
  const avg = rows.length ? Math.round(rows.reduce((a, r) => a + r.score, 0) / rows.length) : 0;
  const term = q.trim().toLowerCase();
  const shown = sortReadiness(
    rows.filter(
      (r) =>
        (status === 'ALL' || r.status === status) &&
        (!term || [r.font.name, r.font.tracking_code, r.font.family_name, r.font.category, r.font.designer].some((v) => String(v ?? '').toLowerCase().includes(term))),
    ),
    sort,
  );
  const filtered = status !== 'ALL' || !!term;
  const resetFilters = () => {
    setQ('');
    setStatus('ALL');
  };

  // Langkah paling mendesak lintas katalog (critical/high).
  const urgent = sortReadiness(rows, 'priority')
    .flatMap((r) => r.steps.filter((s) => s.severity === 'critical' || s.severity === 'high').map((s) => ({ ...s, font: r.font })))
    .slice(0, 6);

  return (
    <div>
      <PageHeader
        index={14}
        title={t('sidebar.item_readiness')}
        subtitle={t('readiness.subtitle')}
        actions={fonts.length > 0 && <WorkspaceSyncButtons />}
      />
      <div className="space-y-6 p-8">
        {!fonts.length ? (
          <Empty
            icon={Rocket}
            title={t('release.no_fonts')}
            action={
              <Button size="sm" onClick={() => navigate('catalog')}>
                <LibraryBig className="size-3.5" aria-hidden="true" /> {t('empty.open_catalog')}
              </Button>
            }
          >
            {t('readiness.empty_hint')}
          </Empty>
        ) : (
          <>
            {/* Ringkasan status — juga berfungsi sebagai filter cepat */}
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {READINESS_STATUS.map((s) => {
                const meta = STATUS_META[s];
                const Icon = meta.icon;
                const active = status === s;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatus(active ? 'ALL' : s)}
                    aria-pressed={active}
                    className={cx(
                      'metal-panel min-w-0 cursor-pointer rounded-xl border p-4 text-left transition-colors duration-180',
                      active ? 'border-line-bright ring-1 ring-line-bright' : 'border-line hover:border-line-strong',
                    )}
                  >
                    <p className="flex items-center gap-1.5 text-xs font-medium text-ink-3">
                      <Icon className={cx('size-3.5', meta.text)} aria-hidden="true" /> {t(`readiness.status_${s}`)}
                    </p>
                    <p className={cx('mt-1 font-display text-3xl font-semibold tabular-nums tracking-tight', meta.text)}>{counts[s]}</p>
                    <p className="mt-1 truncate text-[11px] text-ink-4">{t(`readiness.status_${s}_hint`)}</p>
                  </button>
                );
              })}
              <div className="metal-panel min-w-0 rounded-xl border border-line p-4">
                <p className="text-xs font-medium text-ink-3">{t('readiness.avg_score')}</p>
                <p className="mt-1 font-display text-3xl font-semibold tabular-nums tracking-tight text-ink">{avg}</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-steel">
                  <div className="h-full rounded-full bg-lime-400 transition-[width] duration-180" style={{ width: `${avg}%` }} />
                </div>
              </div>
            </div>

            {urgent.length > 0 && (
              <Card title={t('readiness.urgent_title')} icon={ListChecks} bodyClassName="p-0">
                <ul className="divide-y divide-line-soft">
                  {urgent.map((s, i) => (
                    <li key={`${s.font.id}-${s.code}-${i}`}>
                      <StepButton step={s} font={s.font} navigate={navigate} showFont />
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {/* Filter */}
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-0 flex-1 basis-56">
                <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t('readiness.search')}
                  aria-label={t('readiness.search')}
                  className="h-9 w-full rounded-lg border border-line-strong bg-field pr-3 pl-9 text-sm focus:border-line-bright focus:outline-none"
                />
              </label>
              <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-panel p-1" role="group" aria-label={t('readiness.filter_status')}>
                {['ALL', ...READINESS_STATUS].map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={status === s}
                    onClick={() => setStatus(s)}
                    className={cx(
                      'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors duration-180',
                      status === s ? 'bg-chrome text-forge' : 'text-ink-2 hover:bg-steel hover:text-ink',
                    )}
                  >
                    {s === 'ALL' ? t('common.all') : t(`readiness.status_${s}`)}
                    <span className="ml-1 font-mono text-[10px] tabular-nums opacity-70">{s === 'ALL' ? rows.length : counts[s]}</span>
                  </button>
                ))}
              </div>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label={t('readiness.sort')}
                title={t('readiness.sort')}
                className="h-9 rounded-lg border border-line-strong bg-field px-2 text-xs"
              >
                {SORTS.map((s) => (
                  <option key={s} value={s}>
                    {t(`readiness.sort_${s}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between gap-3 text-[11px] text-ink-3">
              <span>{t('readiness.count', { shown: shown.length, total: rows.length })}</span>
              {filtered && (
                <button type="button" onClick={resetFilters} className="flex cursor-pointer items-center gap-0.5 transition-colors duration-180 hover:text-ink">
                  <X className="size-3" aria-hidden="true" /> {t('common.reset')}
                </button>
              )}
            </div>

            {shown.length === 0 ? (
              <Empty
                icon={SearchX}
                title={t('readiness.no_match')}
                action={
                  <Button size="sm" onClick={resetFilters}>
                    <X className="size-3.5" aria-hidden="true" /> {t('empty.reset_filters')}
                  </Button>
                }
              >
                {t('readiness.no_match_hint')}
              </Empty>
            ) : (
              <ul className="space-y-3">
                {shown.map((r) => (
                  <li key={r.font.id}>
                    <ReadinessRow row={r} navigate={navigate} />
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[11px] text-ink-4">{t('readiness.score_note')}</p>
          </>
        )}
      </div>
    </div>
  );
}

function ReadinessRow({ row, navigate }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { font, score, status, steps, signals, detail } = row;
  const meta = STATUS_META[status];
  const StatusIcon = meta.icon;
  const visible = open ? steps : steps.slice(0, STEP_LIMIT);
  const health = detail.schedule;

  return (
    <article className="metal-panel min-w-0 rounded-xl border border-line">
      <header className="flex flex-wrap items-start gap-4 border-b border-line-soft px-4 py-3">
        <div className="w-16 shrink-0 text-center" title={t('readiness.score_title')}>
          <p className={cx('font-display text-2xl leading-none font-semibold tabular-nums', meta.text)}>{score}</p>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-steel">
            <div className={cx('h-full rounded-full', meta.bar)} style={{ width: `${score}%` }} />
          </div>
          <p className="mt-1 font-mono text-[9.5px] tracking-wider text-ink-4 uppercase">{t('readiness.score')}</p>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('catalog', font.id)}
              className="cursor-pointer rounded bg-forge px-2 py-0.5 font-mono text-xs font-semibold text-lime-400 ring-1 ring-line-strong transition-colors duration-180 hover:ring-line-bright"
              title={t('readiness.open_inspector')}
            >
              {font.tracking_code}
            </button>
            <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset whitespace-nowrap', meta.badge)}>
              <StatusIcon className="size-3" aria-hidden="true" /> {t(`readiness.status_${status}`)}
            </span>
            <StageBadge status={font.stage_status} />
            {health.health !== 'NO_DATE' && <HealthBadge health={health.health} days={health.days_to_launch} />}
          </div>
          <h3 className="mt-1 truncate font-display text-base font-semibold text-ink">{font.name}</h3>
        </div>
        <QuickJump font={font} navigate={navigate} exclude={['readiness']} compact className="shrink-0" />
      </header>

      {/* Sinyal per modul */}
      <div className="grid grid-cols-2 gap-px bg-line-soft sm:grid-cols-4 xl:grid-cols-7">
        {SIGNAL_IDS.map((id, i) => {
          const s = signals[id];
          return (
            <button
              key={id}
              type="button"
              onClick={() => jumpTo(navigate, ...s.to)}
              title={t(`readiness.signal_${id}_hint`)}
              className={cx(
                'group flex min-w-0 cursor-pointer items-center gap-2 bg-panel px-3 py-2 text-left transition-colors duration-180 hover:bg-panel-2',
                // 7 sinyal: sel terakhir melebar agar grid 2/4 kolom tidak berlubang.
                i === SIGNAL_IDS.length - 1 && 'col-span-2 xl:col-span-1',
              )}
            >
              <span className={cx('size-2 shrink-0 rounded-full', TONE_DOT[s.tone])} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] text-ink-3 group-hover:text-ink-2">{t(`readiness.signal_${id}`)}</span>
                <span className="block truncate font-mono text-xs font-semibold text-ink tabular-nums">{s.value}</span>
              </span>
              <span className="sr-only">{t(`readiness.tone_${s.tone}`)}</span>
            </button>
          );
        })}
      </div>

      {/* Langkah berikutnya */}
      <div className="px-4 py-3">
        {steps.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-emerald-300">
            <Rocket className="size-4" aria-hidden="true" /> {t('readiness.no_steps')}
          </p>
        ) : (
          <>
            <p className="mb-1.5 font-mono text-[10px] font-semibold tracking-[0.12em] text-ink-4 uppercase">{t('readiness.next_steps')}</p>
            <ul className="-mx-2 space-y-px">
              {visible.map((s) => (
                <li key={s.code}>
                  <StepButton step={s} font={font} navigate={navigate} />
                </li>
              ))}
            </ul>
            {steps.length > STEP_LIMIT && (
              <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                className="mt-1.5 flex cursor-pointer items-center gap-1 text-xs text-ink-3 transition-colors duration-180 hover:text-ink"
              >
                {open ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
                {open ? t('readiness.show_less') : t('readiness.show_more', { n: steps.length - STEP_LIMIT })}
              </button>
            )}
          </>
        )}
        {detail.trends.length > 0 && (
          <p className="mt-2 truncate text-[11px] text-ink-4">
            {t('readiness.trend_match', { list: detail.trends.slice(0, 3).map((x) => x.trend.name).join(', ') })}
          </p>
        )}
      </div>
    </article>
  );
}

function StepButton({ step, font, navigate, showFont = false }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => jumpTo(navigate, ...step.to)}
      className="group flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors duration-180 hover:bg-steel/60"
    >
      <span className={cx('w-16 shrink-0 rounded px-1.5 py-0.5 text-center font-mono text-[9.5px] font-bold tracking-wider uppercase', SEVERITY_META[step.severity])}>
        {t(`readiness.sev_${step.severity}`)}
      </span>
      {showFont && <span className="shrink-0 font-mono text-[11px] font-semibold text-lime-400">{font.tracking_code}</span>}
      <span className="min-w-0 flex-1 truncate text-sm text-ink-2 group-hover:text-ink">
        {showFont && <span className="text-ink">{font.name} · </span>}
        {t(`readiness.step_${step.code}`, step.params)}
      </span>
      <span className="hidden shrink-0 items-center gap-1 text-[11px] text-ink-4 group-hover:text-ink-2 sm:flex">
        {t(`readiness.goto_${step.to[0]}`)} <ArrowRight className="size-3" aria-hidden="true" />
      </span>
    </button>
  );
}
