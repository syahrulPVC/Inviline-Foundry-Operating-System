import { useState } from 'react';
import { CalendarClock, Plus, Trash2, ExternalLink, RotateCcw, CalendarDays, Store, Megaphone } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { useEntity } from '../../hooks/useStore.js';
import { CHANNEL_GROUPS, CHANNEL_STATUS } from '../../data/channelPresets.js';
import { SCHEDULE_KEYS } from '../../data/schema.js';
import { updateSchedule, addChannel, updateChannel, removeChannel, restorePresetChannels } from '../../services/catalogService.js';
import { scheduleHealth } from '../../utils/schedule.js';
import { Card, Button, HealthBadge, CHANNEL_STATUS_META, cx } from '../ui.jsx';
import { inputCls } from '../Dialog.jsx';
import { useToast } from '../Toaster.jsx';
import ReleaseGateCard from '../release/ReleaseGateCard.jsx';

/** Jadwal Smart Foundry per font + daftar kanal marketplace & showcase. */
export default function SchedulePanel({ font, navigate }) {
  const { t } = useI18n();
  const releases = useEntity('font_releases_and_xray');
  const h = scheduleHealth(font, releases);

  return (
    <div className="space-y-4">
      <Card
        title={t('schedule.title')}
        icon={CalendarClock}
        actions={
          <button onClick={() => navigate('tracking', null, 'calendar')} className="flex items-center gap-1 text-xs text-ink-3 hover:text-ink">
            <CalendarDays className="size-3.5" /> {t('schedule.open_calendar')}
          </button>
        }
      >
        <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
          <div className="grid gap-3 sm:grid-cols-3">
            {SCHEDULE_KEYS.map((key) => (
              <label key={key} className="block text-xs">
                <span className="font-medium text-ink-2">{t(`schedule.${key}`)}</span>
                <input
                  type="date"
                  value={font.schedule?.[key] ?? ''}
                  onChange={(e) => updateSchedule(font.id, { [key]: e.target.value || null })}
                  className={cx(inputCls, 'mt-1 font-mono')}
                />
                <span className="mt-1 block text-[11px] text-ink-4">{t(`schedule.${key}_hint`)}</span>
              </label>
            ))}
          </div>
          <div className="rounded-lg bg-panel-2 p-3 text-xs">
            <p className="mb-2 font-medium text-ink-2">{t('schedule.health_title')}</p>
            <HealthBadge health={h.health} days={h.days_to_launch} />
            <p className="mt-2 text-ink-2">{t(`health.${h.health}_hint`)}</p>
            <p className="mt-2 text-ink-3">
              {t('schedule.qc_state')}: <span className="font-semibold">{h.qc ?? t('schedule.qc_none')}</span>
            </p>
            {h.qc_late && <p className="mt-1 font-medium text-rose-400">{t('schedule.qc_late')}</p>}
          </div>
        </div>
      </Card>

      <ReleaseGateCard font={font} navigate={navigate} />
      <ChannelsCard font={font} />
    </div>
  );
}

function ChannelsCard({ font }) {
  const { t, tError } = useI18n();
  const [draft, setDraft] = useState({ name: '', group: 'MARKETPLACE' });
  const [error, setError] = useState(null);
  const channels = font.channels ?? [];
  const live = channels.filter((c) => c.status === 'LIVE').length;

  function add(e) {
    e.preventDefault();
    try {
      addChannel(font.id, draft);
      setDraft({ name: '', group: draft.group });
      setError(null);
    } catch (err) {
      setError(tError(err));
    }
  }

  return (
    <Card
      title={t('channels.title', { live, total: channels.length })}
      icon={Store}
      actions={
        <button onClick={() => restorePresetChannels(font.id)} className="flex items-center gap-1 text-xs text-ink-3 hover:text-ink" title={t('channels.restore_hint')}>
          <RotateCcw className="size-3.5" /> {t('channels.restore')}
        </button>
      }
      bodyClassName="p-0"
    >
      {CHANNEL_GROUPS.map((group) => {
        const rows = channels.filter((c) => c.group === group);
        return (
          <section key={group} className="border-b border-line-soft last:border-b-0">
            <h4 className="flex items-center gap-2 bg-panel-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-3">
              {group === 'MARKETPLACE' ? <Store className="size-3.5" /> : <Megaphone className="size-3.5" />}
              {t(`channels.group_${group}`)}
            </h4>
            {rows.length === 0 ? (
              <p className="px-4 py-3 text-xs text-ink-4">{t('channels.group_empty')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-left text-xs">
                  <thead className="text-[10px] uppercase tracking-wider text-ink-4">
                    <tr>
                      <th className="px-4 py-1.5 font-medium">{t('channels.col_channel')}</th>
                      <th className="px-2 py-1.5 font-medium">{t('channels.col_status')}</th>
                      <th className="px-2 py-1.5 font-medium">{t('channels.col_scheduled')}</th>
                      <th className="px-2 py-1.5 font-medium">{t('channels.col_live')}</th>
                      <th className="px-2 py-1.5 font-medium">{t('channels.col_url')}</th>
                      <th className="px-2 py-1.5 font-medium">{t('channels.col_sku')}</th>
                      <th className="px-2 py-1.5 font-medium">{t('channels.col_notes')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {rows.map((c) => (
                      <ChannelRow key={c.id} font={font} channel={c} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
      <form onSubmit={add} className="flex flex-wrap items-center gap-2 border-t border-line-soft bg-panel-2 px-4 py-3">
        <span className="text-xs font-medium text-ink-2">{t('channels.add')}</span>
        <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder={t('channels.add_placeholder')} className={cx(inputCls, 'w-56')} />
        <select value={draft.group} onChange={(e) => setDraft({ ...draft, group: e.target.value })} className={cx(inputCls, 'w-44')}>
          {CHANNEL_GROUPS.map((g) => (
            <option key={g} value={g}>
              {t(`channels.group_${g}`)}
            </option>
          ))}
        </select>
        <Button size="sm" variant="primary" type="submit" disabled={!draft.name.trim()}>
          <Plus className="size-3.5" /> {t('common.add')}
        </Button>
        {error && <span className="text-xs text-rose-400">{error}</span>}
      </form>
    </Card>
  );
}

const cellInput = 'h-7 w-full rounded border border-transparent bg-transparent px-1.5 text-xs hover:border-line focus:border-line-bright focus:bg-panel focus:outline-none';

function ChannelRow({ font, channel: c }) {
  const { t, tError } = useI18n();
  const toast = useToast();
  const save = (patch) => {
    try {
      updateChannel(font.id, c.id, patch);
    } catch (err) {
      toast(tError(err), 'error');
    }
  };
  // Teks disimpan saat blur agar tidak menulis storage tiap ketukan.
  const text = (key, props = {}) => (
    <input key={`${c.id}-${key}-${c[key]}`} defaultValue={c[key] ?? ''} onBlur={(e) => e.target.value !== (c[key] ?? '') && save({ [key]: e.target.value })} className={cellInput} {...props} />
  );
  const validUrl = /^https?:\/\//i.test(c.url ?? '');

  return (
    <tr className="align-middle">
      <td className="px-4 py-1.5">
        {c.preset_key ? <span className="font-medium text-ink">{c.name}</span> : text('name', { 'aria-label': t('channels.col_channel') })}
        {!c.preset_key && <span className="ml-1 text-[10px] text-ink-4">{t('channels.custom')}</span>}
      </td>
      <td className="px-2 py-1.5">
        <select value={c.status} onChange={(e) => save({ status: e.target.value })} className={cx('h-7 rounded-full border-0 px-2 text-[11px] font-semibold', CHANNEL_STATUS_META[c.status])} aria-label={t('channels.col_status')}>
          {CHANNEL_STATUS.map((s) => (
            <option key={s} value={s}>
              {t(`channel_status.${s}`)}
            </option>
          ))}
        </select>
      </td>
      <td className="px-2 py-1.5">
        <input type="date" value={c.scheduled_date ?? ''} onChange={(e) => save({ scheduled_date: e.target.value || null })} className={cx(cellInput, 'font-mono')} aria-label={t('channels.col_scheduled')} />
      </td>
      <td className="px-2 py-1.5">
        <input type="date" value={c.live_date ?? ''} onChange={(e) => save({ live_date: e.target.value || null, ...(e.target.value ? { status: 'LIVE' } : {}) })} className={cx(cellInput, 'font-mono')} aria-label={t('channels.col_live')} />
      </td>
      <td className="w-64 px-2 py-1.5">
        <div className="flex items-center gap-1">
          {text('url', { placeholder: 'https://…', type: 'url', 'aria-label': t('channels.col_url') })}
          {validUrl && (
            <a href={c.url} target="_blank" rel="noreferrer noopener" className="text-ink-4 hover:text-ink" title={t('channels.open_link')}>
              <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>
      </td>
      <td className="w-28 px-2 py-1.5">{text('sku', { placeholder: 'SKU', 'aria-label': t('channels.col_sku') })}</td>
      <td className="px-2 py-1.5">{text('notes', { placeholder: '…', 'aria-label': t('channels.col_notes') })}</td>
      <td className="pr-3">
        <button onClick={() => window.confirm(t('channels.remove_confirm', { name: c.name })) && removeChannel(font.id, c.id)} className="rounded p-1 text-ink-4 hover:bg-rose-500/10 hover:text-rose-400" title={t('common.delete')}>
          <Trash2 className="size-3.5" />
        </button>
      </td>
    </tr>
  );
}
