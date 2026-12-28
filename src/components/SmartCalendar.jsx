import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarDays, Rocket, ShieldCheck, RefreshCw, Store, CircleCheck, X } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { collectEvents, scheduleHealth, toIso, SCHEDULE_HEALTH } from '../utils/schedule.js';
import { updateSchedule, updateChannel } from '../services/catalogService.js';
import { Card, HealthBadge, StageBadge, Button, cx } from './ui.jsx';
import { inputCls } from './Dialog.jsx';
import { useToast } from './Toaster.jsx';

export const EVENT_META = {
  target_launch_date: { icon: Rocket, cls: 'bg-chrome text-forge' },
  qc_pass_date: { icon: ShieldCheck, cls: 'bg-emerald-500/15 text-emerald-200' },
  update_date: { icon: RefreshCw, cls: 'bg-sky-500/15 text-sky-200' },
  channel_scheduled: { icon: Store, cls: 'bg-violet-500/15 text-violet-200' },
  channel_live: { icon: CircleCheck, cls: 'bg-lime-400/25 text-lime-100' },
};

function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // Senin = 0
  const start = new Date(year, month, 1 - offset);
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

/** Kalender Smart Foundry: semua tanggal kunci + kanal, bisa diedit via date picker. */
export default function SmartCalendar({ fonts, releases, navigate }) {
  const { t, tError, fmtMonth, fmtDate, weekdays } = useI18n();
  const toast = useToast();
  const today = toIso(new Date());
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const [kinds, setKinds] = useState(() => new Set(Object.keys(EVENT_META)));
  const [editing, setEditing] = useState(null);

  const events = useMemo(() => collectEvents(fonts).filter((e) => kinds.has(e.kind)), [fonts, kinds]);
  const byDate = useMemo(() => {
    const m = new Map();
    for (const e of events) m.set(e.date, [...(m.get(e.date) ?? []), e]);
    return m;
  }, [events]);
  const days = monthGrid(cursor.y, cursor.m);
  const shift = (n) => setCursor(({ y, m }) => ({ y: m + n < 0 ? y - 1 : m + n > 11 ? y + 1 : y, m: (m + n + 12) % 12 }));

  function saveDate(ev, value) {
    const v = value || null;
    if (ev.field.type === 'schedule') updateSchedule(ev.font.id, { [ev.field.key]: v });
    else {
      try {
        updateChannel(ev.font.id, ev.field.id, { [ev.field.key]: v });
      } catch (err) {
        toast(tError(err), 'error');
      }
    }
    setEditing(null);
  }

  const evLabel = (e) => (e.channel ? `${e.channel.name}` : t(`schedule.${e.kind}`));

  const upcoming = fonts
    .map((f) => ({ font: f, ...scheduleHealth(f, releases, today) }))
    .filter((x) => x.health !== 'NO_DATE')
    .sort((a, b) => SCHEDULE_HEALTH.indexOf(a.health) - SCHEDULE_HEALTH.indexOf(b.health) || (a.font.schedule.target_launch_date ?? '').localeCompare(b.font.schedule.target_launch_date ?? ''));

  return (
    <div className="grid gap-6 2xl:grid-cols-[1fr_380px]">
      <Card
        title={fmtMonth(new Date(cursor.y, cursor.m, 1))}
        icon={CalendarDays}
        actions={
          <div className="flex items-center gap-1">
            <Button size="sm" variant="ghost" onClick={() => shift(-1)} aria-label={t('calendar.prev')}>
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              size="sm"
              onClick={() => {
                const d = new Date();
                setCursor({ y: d.getFullYear(), m: d.getMonth() });
              }}
            >
              {t('calendar.today')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => shift(1)} aria-label={t('calendar.next')}>
              <ChevronRight className="size-4" />
            </Button>
          </div>
        }
        bodyClassName="p-0"
      >
        <div className="flex flex-wrap gap-1.5 border-b border-line-soft px-4 py-2.5">
          {Object.entries(EVENT_META).map(([k, m]) => (
            <button
              key={k}
              onClick={() =>
                setKinds((s) => {
                  const n = new Set(s);
                  n.has(k) ? n.delete(k) : n.add(k);
                  return n;
                })
              }
              className={cx('flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', kinds.has(k) ? m.cls : 'bg-steel text-ink-4 line-through')}
            >
              <m.icon className="size-3" /> {t(`schedule.${k}`)}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-7 border-b border-line-soft bg-panel-2 text-center text-[11px] font-medium text-ink-3">
          {weekdays().map((w) => (
            <div key={w} className="py-1.5">
              {w}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const iso = toIso(d);
            const evs = byDate.get(iso) ?? [];
            const inMonth = d.getMonth() === cursor.m;
            return (
              <div key={iso} className={cx('min-h-28 border-r border-b border-line-soft p-1.5 [&:nth-child(7n)]:border-r-0', !inMonth && 'bg-panel-2/70')}>
                <p className={cx('mb-1 text-right text-[11px]', iso === today ? 'font-bold text-lime-300' : inMonth ? 'text-ink-2' : 'text-ink-4')}>
                  {iso === today ? <span className="rounded-full bg-lime-300 px-1.5 text-forge">{d.getDate()}</span> : d.getDate()}
                </p>
                <div className="space-y-0.5">
                  {evs.map((e) => {
                    const M = EVENT_META[e.kind];
                    return (
                      <button
                        key={e.id}
                        onClick={() => setEditing(e)}
                        title={`${e.font.tracking_code} ${e.font.name} — ${evLabel(e)}`}
                        className={cx('flex w-full items-center gap-1 truncate rounded px-1 py-0.5 text-left text-[10px] font-medium hover:opacity-80', M.cls)}
                      >
                        <M.icon className="size-2.5 shrink-0" />
                        <span className="truncate">
                          {e.font.tracking_code} · {evLabel(e)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="space-y-4">
        {editing && (
          <Card
            title={t('calendar.edit_date')}
            actions={
              <button onClick={() => setEditing(null)} className="text-ink-4 hover:text-ink-2" aria-label={t('common.close')}>
                <X className="size-4" />
              </button>
            }
          >
            <p className="text-sm font-semibold">
              {editing.font.tracking_code} · {editing.font.name}
            </p>
            <p className="mb-3 text-xs text-ink-3">
              {evLabel(editing)}
              {editing.channel && ` — ${t(`schedule.${editing.kind}`)}`}
            </p>
            <input type="date" defaultValue={editing.date} key={editing.id} onChange={(e) => e.target.value && saveDate(editing, e.target.value)} className={cx(inputCls, 'font-mono')} />
            <div className="mt-3 flex justify-between gap-2">
              <Button size="sm" variant="danger" onClick={() => saveDate(editing, null)}>
                {t('calendar.clear_date')}
              </Button>
              <Button size="sm" onClick={() => navigate('catalog', editing.font.id, 'schedule')}>
                {t('calendar.open_font')}
              </Button>
            </div>
          </Card>
        )}
        <Card title={t('calendar.launch_board')}>
          {upcoming.length === 0 ? (
            <p className="text-xs text-ink-3">{t('calendar.no_launch')}</p>
          ) : (
            <ul className="space-y-2">
              {upcoming.map(({ font, health, days_to_launch, qc, qc_late }) => (
                <li key={font.id} className="rounded-lg border border-line p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <button onClick={() => navigate('catalog', font.id, 'schedule')} className="min-w-0 truncate text-left text-sm font-semibold hover:underline">
                      <span className="font-mono text-[11px] text-ink-4">{font.tracking_code}</span> {font.name}
                    </button>
                    <HealthBadge health={health} days={days_to_launch} />
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-3">
                    <StageBadge status={font.stage_status} />
                    <span>
                      <Rocket className="mr-0.5 inline size-3" />
                      {fmtDate(font.schedule.target_launch_date)}
                    </span>
                    <span>
                      QC: <b className={qc === 'PASS' ? 'text-emerald-300' : qc === 'FAIL' ? 'text-rose-300' : ''}>{qc ?? '—'}</b>
                      {font.schedule.qc_pass_date && ` · ${fmtDate(font.schedule.qc_pass_date)}`}
                    </span>
                    {qc_late && <span className="font-semibold text-rose-400">{t('schedule.qc_late_short')}</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
