import { useEffect, useRef } from 'react';
import { FileSpreadsheet, Activity, AlertTriangle, ArrowRight, Cpu, UploadCloud, CalendarClock, Store } from 'lucide-react';
import { useEntity } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { STAGE_STATUS, ENTITIES } from '../data/schema.js';
import { CHANNEL_PRESETS } from '../data/channelPresets.js';
import { openQcAlerts } from '../services/qcAlerts.js';
import { scheduleHealth, SCHEDULE_HEALTH } from '../utils/schedule.js';
import { PageHeader, Card, Stat, StageBadge, HealthBadge, STAGE_BAR, PhaseBadge, QcBadge, cx } from '../components/ui.jsx';
import UploadXrayButton from '../components/UploadXrayButton.jsx';
import ReleaseOverviewCard from '../components/release/ReleaseOverviewCard.jsx';
import { listCategories, categoryLabel } from '../data/categories.js';

export default function ControlRoom({ navigate, view }) {
  const { t, fmtDate, fmtDateTime } = useI18n();
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const notes = useEntity('handover_notes');
  const jobs = useEntity('jobs');
  const analyticsRef = useRef(null);
  // #/control/-/analytics (menu Analytics) → gulir ke blok cakupan kanal & kategori.
  useEffect(() => {
    if (view === 'analytics') analyticsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [view]);

  const byStage = Object.fromEntries(STAGE_STATUS.map((s) => [s, fonts.filter((f) => f.stage_status === s)]));
  const xrayed = releases.filter((r) => r.source === 'UPLOAD');
  const passRate = xrayed.length ? Math.round((xrayed.filter((r) => r.xray_status === 'PASS').length / xrayed.length) * 100) : null;
  const openAlerts = openQcAlerts(notes, fonts);
  const recentJobs = [...jobs].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6);
  const totalStyles = fonts.reduce((a, f) => a + (f.styles?.length ?? 0), 0);

  const healthRows = fonts
    .map((f) => ({ font: f, ...scheduleHealth(f, releases) }))
    .filter((x) => x.health !== 'NO_DATE' && x.health !== 'LAUNCHED')
    .sort((a, b) => SCHEDULE_HEALTH.indexOf(a.health) - SCHEDULE_HEALTH.indexOf(b.health) || (a.days_to_launch ?? 0) - (b.days_to_launch ?? 0));
  const atRisk = healthRows.filter((x) => ['OVERDUE', 'BLOCKED', 'AT_RISK'].includes(x.health)).length;

  const presetLive = CHANNEL_PRESETS.map((p) => ({
    ...p,
    live: fonts.filter((f) => (f.channels ?? []).some((c) => c.preset_key === p.key && c.status === 'LIVE')).length,
    scheduled: fonts.filter((f) => (f.channels ?? []).some((c) => c.preset_key === p.key && c.status === 'SCHEDULED')).length,
  }));

  return (
    <div>
      <PageHeader index={1} title={t('nav.control')} subtitle={t('control.subtitle')} actions={<UploadXrayButton onDone={(f) => navigate('catalog', f.id)} />} />
      <div className="space-y-6 p-8">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
          <Stat label={t('control.stat_fonts')} value={fonts.length} hint={t('control.stat_fonts_hint', { styles: totalStyles, files: fonts.filter((f) => f.has_binary).length })} onClick={() => navigate('catalog')} />
          <Stat label={t('stage.PUBLISHED')} value={byStage.PUBLISHED.length} tone="emerald" onClick={() => navigate('tracking')} />
          <Stat label={t('control.stat_needs_fix')} value={byStage.NEEDS_FIX.length} tone="rose" onClick={() => navigate('readiness')} />
          <Stat label={t('control.stat_pass_rate')} value={passRate == null ? '—' : `${passRate}%`} hint={t('control.stat_pass_rate_hint', { count: xrayed.length })} tone="sky" onClick={() => navigate('tracking')} />
          <Stat label={t('control.stat_alerts')} value={openAlerts.length} tone={openAlerts.length ? 'amber' : 'zinc'} onClick={() => navigate('notes')} />
          <Stat label={t('control.stat_schedule_risk')} value={atRisk} tone={atRisk ? 'rose' : 'zinc'} hint={t('control.stat_schedule_risk_hint')} onClick={() => navigate('tracking', null, 'calendar')} />
        </div>

        <ReleaseOverviewCard navigate={navigate} />

        {/* Pipeline board */}
        <Card title={t('control.pipeline')} icon={Activity} bodyClassName="p-0">
          <div className="flex h-2 overflow-hidden">
            {STAGE_STATUS.map((s) => (
              <div key={s} className={STAGE_BAR[s]} style={{ width: `${fonts.length ? (byStage[s].length / fonts.length) * 100 : 0}%` }} />
            ))}
          </div>
          <div className="grid grid-cols-1 divide-y divide-line-soft md:grid-cols-5 md:divide-x md:divide-y-0">
            {STAGE_STATUS.map((s) => (
              <div key={s} className="min-h-40 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <StageBadge status={s} />
                  <span className="font-mono text-xs text-ink-4">{byStage[s].length}</span>
                </div>
                <div className="space-y-1.5">
                  {byStage[s].map((f) => (
                    <button key={f.id} onClick={() => navigate('catalog', f.id)} className="w-full rounded-md border border-line bg-panel px-2.5 py-2 text-left hover:border-line-bright">
                      <p className="font-mono text-[10px] text-ink-4">
                        {f.tracking_code} · {categoryLabel(f.category, t)} · {t('catalog.styles_count', { count: f.styles?.length ?? 0 })}
                      </p>
                      <p className="truncate text-xs font-semibold">{f.name}</p>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <div ref={analyticsRef} id="analytics" className="grid scroll-mt-6 gap-6 lg:grid-cols-2">
          <Card
            title={t('control.schedule')}
            icon={CalendarClock}
            actions={
              <button onClick={() => navigate('tracking', null, 'calendar')} className="flex items-center gap-1 text-xs text-ink-3 hover:text-ink">
                {t('control.open_calendar')} <ArrowRight className="size-3" />
              </button>
            }
          >
            {healthRows.length ? (
              <ul className="divide-y divide-line-soft">
                {healthRows.slice(0, 6).map(({ font, health, days_to_launch, qc }) => (
                  <li key={font.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                    <button onClick={() => navigate('catalog', font.id, 'schedule')} className="min-w-0 truncate text-left hover:underline">
                      <span className="font-mono text-ink-4">{font.tracking_code}</span> <span className="font-semibold">{font.name}</span>
                    </button>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-ink-3">{fmtDate(font.schedule.target_launch_date)}</span>
                      <QcBadge status={qc ?? 'PENDING'} />
                      <HealthBadge health={health} days={days_to_launch} />
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-ink-3">{t('control.no_schedule')}</p>
            )}
          </Card>

          <Card title={t('control.channels')} icon={Store}>
            <div className="space-y-2">
              {presetLive.map((p) => (
                <div key={p.key} className="flex items-center gap-3 text-xs">
                  <span className="w-36 truncate text-ink-2">{p.name}</span>
                  <div className="flex h-2 flex-1 overflow-hidden rounded-full bg-steel">
                    <div className="h-full bg-lime-500" style={{ width: `${fonts.length ? (p.live / fonts.length) * 100 : 0}%` }} />
                    <div className="h-full bg-violet-400" style={{ width: `${fonts.length ? (p.scheduled / fonts.length) * 100 : 0}%` }} />
                  </div>
                  <span className="w-20 text-right font-mono text-ink-3">
                    {p.live}/{fonts.length}
                    {p.scheduled ? ` +${p.scheduled}` : ''}
                  </span>
                </div>
              ))}
            </div>
            <p className="mt-3 flex gap-3 text-[11px] text-ink-4">
              <span>
                <span className="mr-1 inline-block size-2 rounded-full bg-lime-500" />
                {t('channel_status.LIVE')}
              </span>
              <span>
                <span className="mr-1 inline-block size-2 rounded-full bg-violet-400" />
                {t('channel_status.SCHEDULED')}
              </span>
            </p>
          </Card>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <Card title={t('control.categories')}>
            <div className="space-y-2.5">
              {listCategories(fonts)
                .map((c) => [c, fonts.filter((f) => f.category === c).length])
                .filter(([, n]) => n > 0)
                .sort((a, b) => b[1] - a[1])
                .map(([c, n]) => {
                return (
                  <div key={c} className="flex items-center gap-3 text-xs">
                    <span className="w-24 truncate text-ink-2" title={categoryLabel(c, t)}>{categoryLabel(c, t)}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-steel">
                      <div className="h-full rounded-full bg-chrome-hover" style={{ width: `${fonts.length ? (n / fonts.length) * 100 : 0}%` }} />
                    </div>
                    <span className="w-6 text-right font-mono">{n}</span>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card
            title={t('control.alerts')}
            icon={AlertTriangle}
            actions={
              <button onClick={() => navigate('notes')} className="flex items-center gap-1 text-xs text-ink-3 hover:text-ink">
                {t('common.all')} <ArrowRight className="size-3" />
              </button>
            }
          >
            {openAlerts.length ? (
              <ul className="space-y-2">
                {openAlerts.slice(0, 4).map(({ key, note: n }) => {
                  const f = fonts.find((x) => x.id === n.font_id);
                  return (
                    <li key={key} className="rounded-md bg-rose-500/10 px-3 py-2 text-xs">
                      <p className="font-semibold text-rose-200">{f ? `${f.tracking_code} · ${f.name}` : t('notes.general')}</p>
                      <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-rose-300">
                        <NoteBodyText note={n} />
                      </p>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-xs text-ink-3">{t('control.no_alerts')}</p>
            )}
          </Card>

          <Card title={t('control.jobs')} icon={Cpu}>
            {recentJobs.length ? (
              <ul className="space-y-1.5 text-xs">
                {recentJobs.map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      <span className="font-mono text-[10px] text-ink-4">{j.type}</span> {j.input?.file_name}
                    </span>
                    <span
                      className={cx(
                        'shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold',
                        j.status === 'DONE' && 'bg-emerald-500/15 text-emerald-300',
                        j.status === 'FAILED' && 'bg-rose-500/15 text-rose-300',
                        (j.status === 'RUNNING' || j.status === 'QUEUED') && 'bg-sky-500/15 text-sky-300',
                      )}
                    >
                      {t(`job_status.${j.status}`)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-ink-3">{t('control.no_jobs')}</p>
            )}
          </Card>
        </div>

        <Card title={t('control.latest_releases')} bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-panel-2 text-[11px] text-ink-3">
                <tr>
                  <th className="px-4 py-2 font-medium">{t('tracking.col_code')}</th>
                  <th className="px-4 py-2 font-medium">{t('style.name')}</th>
                  <th className="px-4 py-2 font-medium">{t('tracking.col_version')}</th>
                  <th className="px-4 py-2 font-medium">{t('control.source')}</th>
                  <th className="px-4 py-2 font-medium">X-Ray</th>
                  <th className="px-4 py-2 font-medium">{t('control.time')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {[...releases]
                  .sort((a, b) => b.created_at.localeCompare(a.created_at))
                  .slice(0, 6)
                  .map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2 font-mono font-semibold">{r.tracking_code}</td>
                      <td className="px-4 py-2">{r.style_name ?? '—'}</td>
                      <td className="px-4 py-2">v{r.version}</td>
                      <td className="px-4 py-2 text-ink-3">{r.source === 'UPLOAD' ? r.file_name : t('tracking.seed')}</td>
                      <td className="px-4 py-2">
                        <QcBadge status={r.xray_status} />
                      </td>
                      <td className="px-4 py-2 text-ink-3">{fmtDateTime(r.created_at)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Fase 2 placeholder */}
        <Card title={t('control.csv_title')} icon={FileSpreadsheet} actions={<PhaseBadge phase={2} />} className="border-dashed">
          <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
            <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-line bg-panel-2 p-8 text-center">
              <UploadCloud className="mb-2 size-8 text-steel-4" />
              <p className="text-sm font-medium text-ink-3">{t('control.csv_drop')}</p>
              <p className="mt-1 text-xs text-ink-4">{t('control.csv_drop_hint')}</p>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold text-ink-2">{t('control.csv_contract')}</p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-line-soft">
                    {Object.entries(ENTITIES.market_metrics_monthly.fields).map(([k, v]) => (
                      <tr key={k}>
                        <td className="py-1.5 pr-3 font-mono font-semibold">{k}</td>
                        <td className="py-1.5 text-ink-3">{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-[11px] text-ink-4">{t('control.csv_widgets')}</p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

/** Isi catatan: pesan sistem terstruktur diterjemahkan, catatan manual apa adanya. */
export function NoteBodyText({ note }) {
  const { t, tNote } = useI18n();
  const sys = note.system;
  if (sys?.kind === 'XRAY_FAIL') {
    return (
      <>
        {t('notes.xray_fail_head', { code: sys.tracking_code, name: sys.font_name, style: sys.style_name ?? '', version: sys.version })}
        {sys.errors.map((e) => `\n• ${tNote({ level: 'error', ...e })}`).join('')}
      </>
    );
  }
  return note.body;
}
