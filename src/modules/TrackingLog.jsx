import { Fragment, useState } from 'react';
import { ChevronRight, Rocket, Cpu, ListTree, CalendarDays } from 'lucide-react';
import storage from '../services/storageService.js';
import { todayIso } from '../services/catalogService.js';
import { useEntity } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { scheduleHealth } from '../utils/schedule.js';
import { PageHeader, Card, StageSelect, QcBadge, HealthBadge, cx, fmtBytes } from '../components/ui.jsx';
import SmartCalendar from '../components/SmartCalendar.jsx';
import { categoryLabel } from '../data/categories.js';

export default function TrackingLog({ navigate, view }) {
  const { t } = useI18n();
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const tab = view === 'calendar' ? 'calendar' : 'log';

  return (
    <div>
      <PageHeader
        index={3}
        title={t('nav.tracking')}
        subtitle={t('tracking.subtitle')}
        actions={
          <div className="flex rounded-lg bg-steel p-1">
            {[
              ['log', ListTree, t('tracking.tab_log')],
              ['calendar', CalendarDays, t('tracking.tab_calendar')],
            ].map(([id, Icon, label]) => (
              <button
                key={id}
                onClick={() => navigate('tracking', null, id === 'calendar' ? 'calendar' : null)}
                className={cx('flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium', tab === id ? 'bg-panel text-ink shadow-sm' : 'text-ink-3 hover:text-ink')}
              >
                <Icon className="size-4" /> {label}
              </button>
            ))}
          </div>
        }
      />
      <div className="space-y-6 p-8">{tab === 'calendar' ? <SmartCalendar fonts={fonts} releases={releases} navigate={navigate} /> : <ReleaseLog fonts={fonts} releases={releases} navigate={navigate} />}</div>
    </div>
  );
}

function ReleaseLog({ fonts, releases, navigate }) {
  const { t, fmtDate, fmtDateTime, tError } = useI18n();
  const jobs = useEntity('jobs');
  const [open, setOpen] = useState(() => new Set());

  const toggle = (id) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  function markReleased(r) {
    storage.update('font_releases_and_xray', r.id, { released_at: new Date().toISOString() });
    const font = storage.get('fonts', r.font_id);
    storage.update('fonts', r.font_id, {
      stage_status: 'PUBLISHED',
      current_version: r.version,
      schedule: { ...font.schedule, target_launch_date: font.schedule?.target_launch_date ?? todayIso() },
    });
  }

  const sorted = [...fonts].sort((a, b) => a.tracking_code.localeCompare(b.tracking_code));

  return (
    <>
      <Card bodyClassName="p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left text-sm">
            <thead className="border-b border-line bg-panel-2 text-[11px] uppercase tracking-wider text-ink-3">
              <tr>
                <th className="w-8" />
                <th className="px-3 py-2.5 font-medium">{t('tracking.col_code')}</th>
                <th className="px-3 py-2.5 font-medium">{t('tracking.col_name')}</th>
                <th className="px-3 py-2.5 font-medium">{t('field.styles')}</th>
                <th className="px-3 py-2.5 font-medium">{t('tracking.col_version')}</th>
                <th className="px-3 py-2.5 font-medium">{t('tracking.col_xray')}</th>
                <th className="px-3 py-2.5 font-medium">{t('tracking.col_launch')}</th>
                <th className="px-3 py-2.5 font-medium">{t('field.stage')}</th>
                <th className="px-3 py-2.5 font-medium">{t('tracking.col_updated')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {sorted.map((f) => {
                const rs = releases.filter((r) => r.font_id === f.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
                const h = scheduleHealth(f, releases);
                const isOpen = open.has(f.id);
                return (
                  <Fragment key={f.id}>
                    <tr className="hover:bg-panel-2">
                      <td className="pl-3">
                        <button onClick={() => toggle(f.id)} className="rounded p-1 text-ink-4 hover:bg-steel-2" aria-expanded={isOpen} aria-label={t('tracking.toggle_history')}>
                          <ChevronRight className={cx('size-4 transition-transform', isOpen && 'rotate-90')} />
                        </button>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold">{f.tracking_code}</td>
                      <td className="px-3 py-2.5">
                        <button onClick={() => navigate('catalog', f.id)} className="font-medium hover:underline">
                          {f.name}
                        </button>
                        <p className="text-[11px] text-ink-4">{categoryLabel(f.category, t)}</p>
                      </td>
                      <td className="max-w-48 truncate px-3 py-2.5 text-xs text-ink-2" title={(f.styles ?? []).map((s) => s.name).join(', ')}>
                        {(f.styles ?? []).map((s) => s.name).join(', ') || '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs">{f.current_version ? `v${f.current_version}` : '—'}</td>
                      <td className="px-3 py-2.5">{rs[0] ? <QcBadge status={h.qc ?? rs[0].xray_status} /> : <QcBadge status="PENDING" />}</td>
                      <td className="px-3 py-2.5 text-xs">
                        <p className="font-mono">{fmtDate(f.schedule?.target_launch_date)}</p>
                        {h.health !== 'NO_DATE' && <HealthBadge health={h.health} days={h.days_to_launch} />}
                      </td>
                      <td className="px-3 py-2.5">
                        <StageSelect value={f.stage_status} onChange={(v) => storage.update('fonts', f.id, { stage_status: v })} />
                      </td>
                      <td className="px-3 py-2.5 text-xs text-ink-3">{fmtDate(f.updated_at)}</td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-panel-2/70">
                        <td />
                        <td colSpan={8} className="px-3 pt-1 pb-4">
                          {rs.length ? (
                            <ol className="relative ml-2 space-y-2 border-l border-line-strong pl-5">
                              {rs.map((r) => (
                                <li key={r.id} className="relative">
                                  <span className={cx('absolute top-1.5 -left-[25px] size-2.5 rounded-full ring-2 ring-white', r.released_at ? 'bg-emerald-500' : 'bg-steel-4')} />
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                                    <span className="font-mono font-semibold">v{r.version}</span>
                                    {r.style_name && <span className="rounded bg-steel-2 px-1.5 py-0.5 text-[11px] font-medium">{r.style_name}</span>}
                                    <QcBadge status={r.xray_status} />
                                    <span className="text-ink-3">{r.source === 'UPLOAD' ? `${r.file_name} · ${r.format} · ${fmtBytes(r.file_size)}` : t('tracking.seed')}</span>
                                    <span className="text-ink-4">{t('tracking.logged', { when: fmtDateTime(r.created_at) })}</span>
                                    {r.released_at ? (
                                      <span className="text-emerald-300">{t('tracking.released', { when: fmtDate(r.released_at) })}</span>
                                    ) : (
                                      r.xray_status === 'PASS' && (
                                        <button onClick={() => markReleased(r)} className="flex items-center gap-1 rounded bg-chrome px-2 py-0.5 text-[11px] text-forge hover:bg-steel-3">
                                          <Rocket className="size-3" /> {t('tracking.mark_released')}
                                        </button>
                                      )
                                    )}
                                  </div>
                                  {r.xray_report?.counts ? (
                                    <p className="mt-0.5 text-[11px] text-ink-3">{t('audit.counts', { errors: r.xray_report.counts.errors, warnings: r.xray_report.counts.warnings, info: r.xray_report.counts.info })}</p>
                                  ) : (
                                    r.source === 'SEED' && <p className="mt-0.5 text-[11px] text-ink-3">{t('tracking.seed_note')}</p>
                                  )}
                                </li>
                              ))}
                            </ol>
                          ) : (
                            <p className="text-xs text-ink-3">{t('tracking.no_release')}</p>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={t('tracking.jobs')} icon={Cpu} bodyClassName="p-0">
        {jobs.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-panel-2 text-[11px] text-ink-3">
                <tr>
                  <th className="px-4 py-2 font-medium">{t('tracking.job')}</th>
                  <th className="px-4 py-2 font-medium">{t('tracking.job_type')}</th>
                  <th className="px-4 py-2 font-medium">{t('tracking.job_input')}</th>
                  <th className="px-4 py-2 font-medium">{t('tracking.job_status')}</th>
                  <th className="px-4 py-2 font-medium">{t('tracking.job_duration')}</th>
                  <th className="px-4 py-2 font-medium">{t('tracking.job_error')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {[...jobs]
                  .sort((a, b) => b.created_at.localeCompare(a.created_at))
                  .map((j) => {
                    const err = j.error ? (j.error_code ? tError({ code: j.error_code, params: j.error_params ?? {}, message: j.error }) : j.error) : '';
                    return (
                      <tr key={j.id}>
                        <td className="px-4 py-2 font-mono text-[10px] text-ink-4">{j.id}</td>
                        <td className="px-4 py-2 font-mono">{j.type}</td>
                        <td className="px-4 py-2">{j.input?.file_name}</td>
                        <td className="px-4 py-2 font-mono font-semibold">{t(`job_status.${j.status}`)}</td>
                        <td className="px-4 py-2 text-ink-3">{j.started_at && j.finished_at ? `${new Date(j.finished_at) - new Date(j.started_at)} ms` : '—'}</td>
                        <td className="max-w-sm truncate px-4 py-2 text-rose-400" title={err}>
                          {err}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-4 text-xs text-ink-3">{t('tracking.no_jobs')}</p>
        )}
      </Card>
    </>
  );
}
