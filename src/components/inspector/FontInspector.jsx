import { useEffect, useState } from 'react';
import { Type, Layers, Ruler, Grid3x3, Loader2, AlertTriangle, ArrowLeft, Info, Shapes, CalendarClock } from 'lucide-react';
import storage from '../../services/storageService.js';
import { updateFont } from '../../services/catalogService.js';
import { useEntity, useStyleRuntime } from '../../hooks/useStore.js';
import { useI18n } from '../../i18n/index.jsx';
import { scheduleHealth } from '../../utils/schedule.js';
import { StageSelect, QcBadge, HealthBadge, categoryFallback, cx } from '../ui.jsx';
import UploadXrayButton from '../UploadXrayButton.jsx';
import SpecimenPanel from './SpecimenPanel.jsx';
import WaterfallPanel from './WaterfallPanel.jsx';
import MetricsPanel from './MetricsPanel.jsx';
import GlyphAuditPanel from './GlyphAuditPanel.jsx';
import DetailsPanel from './DetailsPanel.jsx';
import StylesPanel from './StylesPanel.jsx';
import SchedulePanel from './SchedulePanel.jsx';
import CategorySelect from '../CategorySelect.jsx';
import { categoryLabel } from '../../data/categories.js';

const TABS = [
  { id: 'details', icon: Info },
  { id: 'styles', icon: Shapes },
  { id: 'specimen', icon: Type },
  { id: 'waterfall', icon: Layers },
  { id: 'metrics', icon: Ruler },
  { id: 'glyphs', icon: Grid3x3 },
  { id: 'schedule', icon: CalendarClock },
];
const STYLE_TABS = new Set(['specimen', 'waterfall', 'metrics', 'glyphs']);

/** Metrik estimasi untuk style tanpa file (seed/manual) — ditandai jelas di UI. */
const ESTIMATED_METRICS = { upm: 1000, ascender: 800, descender: -200, cap_height: 700, x_height: 500, baseline: 0, estimated: true };

export default function FontInspector({ font, navigate, initialTab }) {
  const { t, fmtDateTime } = useI18n();
  const [tab, setTab] = useState(TABS.some((x) => x.id === initialTab) ? initialTab : 'specimen');
  // Ikuti tab dari URL (#/catalog/<id>/<tab>) saat berpindah lewat link internal.
  useEffect(() => {
    if (TABS.some((x) => x.id === initialTab)) setTab(initialTab);
  }, [initialTab]);
  const styles = font.styles ?? [];
  const [styleId, setStyleId] = useState(() => (styles.find((s) => s.binary_key) ?? styles[0])?.id ?? null);
  const style = styles.find((s) => s.id === styleId) ?? styles.find((s) => s.binary_key) ?? styles[0] ?? null;

  const { runtime, loading } = useStyleRuntime(style);
  const releases = useEntity('font_releases_and_xray');
  const latest = releases.find((r) => r.id === (style?.latest_release_id ?? font.latest_release_id)) ?? null;
  const health = scheduleHealth(font, releases);

  const summary = runtime?.summary ?? (style?.latest_release_id ? latest?.xray_report : null) ?? (!styles.length ? latest?.xray_report : null) ?? null;
  const fallback = categoryFallback(font.category);
  const fontFamily = runtime?.cssFamily ? `"${runtime.cssFamily}", ${fallback}` : fallback;
  const metrics = summary?.metrics ?? ESTIMATED_METRICS;
  const usingFallback = !runtime?.cssFamily;
  // Preview tanpa file: tiru weight/italic style lewat CSS.
  const cssStyle = usingFallback && style ? { fontWeight: style.weight, fontStyle: style.italic ? 'italic' : 'normal' } : {};

  const ctx = { font, style, fontFamily, cssStyle, metrics, summary, runtime, usingFallback, setStyleId, setTab };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <button onClick={() => navigate('catalog')} className="mb-3 flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900">
          <ArrowLeft className="size-3" /> {t('inspector.all_fonts')}
        </button>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-xs font-semibold text-lime-400">{font.tracking_code}</span>
              <CategorySelect
                value={font.category}
                onChange={(category) => updateFont(font.id, { category })}
                className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs font-medium text-zinc-600"
                inputClassName="h-6 w-40 rounded border border-zinc-300 px-1.5 text-xs"
                title={t('field.category')}
                aria-label={t('field.category')}
              />
              {summary && <QcBadge status={summary.status} />}
              {health.health !== 'NO_DATE' && <HealthBadge health={health.health} days={health.days_to_launch} />}
            </div>
            <h2 className="mt-2 truncate text-2xl font-semibold tracking-tight">{font.name}</h2>
            <p className="mt-1 text-sm text-zinc-500">
              {summary ? (
                <>
                  {summary.metadata.family} · {style?.name ?? summary.metadata.subfamily} · {summary.metadata.version ?? '—'} · {summary.file.format}
                </>
              ) : (
                font.description || t('inspector.no_file_yet')
              )}
            </p>
            <MoodTags font={font} />
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              {t('field.stage')}
              <StageSelect value={font.stage_status} onChange={(v) => storage.update('fonts', font.id, { stage_status: v })} />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <UploadXrayButton targetFontId={font.id} size="sm" variant="secondary" label={t('inspector.upload_style')} onDone={() => {}} />
              {style && (
                <UploadXrayButton targetFontId={font.id} targetStyleId={style.id} size="sm" variant="ghost" label={t('inspector.replace_style_file', { style: style.name })} />
              )}
            </div>
            {latest && <p className="text-[11px] text-zinc-400">{t('inspector.last_xray', { when: fmtDateTime(latest.created_at) })}</p>}
          </div>
        </div>

        {/* Style switcher */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-zinc-100 pt-3">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">{t('inspector.family_styles')}</span>
          {styles.map((s) => (
            <button
              key={s.id}
              onClick={() => setStyleId(s.id)}
              className={cx(
                'flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset',
                style?.id === s.id ? 'bg-zinc-900 text-white ring-zinc-900' : 'bg-white text-zinc-700 ring-zinc-300 hover:bg-zinc-50',
              )}
              title={s.file_name ?? t('styles.no_file')}
            >
              <span className={cx('size-1.5 rounded-full', s.xray_status === 'PASS' ? 'bg-emerald-500' : s.xray_status === 'FAIL' ? 'bg-rose-500' : 'bg-zinc-300')} />
              {s.name}
            </button>
          ))}
          {!styles.length && <span className="text-xs text-zinc-400">{t('styles.empty_short')}</span>}
          <button onClick={() => setTab('styles')} className="ml-1 text-[11px] text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline">
            {t('inspector.manage_styles')}
          </button>
        </div>

        {loading && (
          <p className="mt-3 flex items-center gap-2 text-xs text-zinc-500">
            <Loader2 className="size-3 animate-spin" /> {t('inspector.loading_file')}
          </p>
        )}
        {usingFallback && !loading && STYLE_TABS.has(tab) && (
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            {t('inspector.fallback_warning', { category: categoryLabel(font.category, t) })}
          </p>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 overflow-x-auto rounded-xl border border-zinc-200 bg-white p-1 shadow-sm" role="tablist">
        {TABS.map(({ id, icon: Icon }) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => {
              setTab(id);
              navigate?.('catalog', font.id, id);
            }}
            className={cx(
              'flex flex-1 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[12.5px] font-medium whitespace-nowrap transition-colors',
              tab === id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100',
            )}
          >
            <Icon className="size-4" /> {t(`tab.${id}`)}
          </button>
        ))}
      </div>

      {tab === 'details' && <DetailsPanel {...ctx} navigate={navigate} />}
      {tab === 'styles' && <StylesPanel {...ctx} />}
      {tab === 'specimen' && <SpecimenPanel {...ctx} />}
      {tab === 'waterfall' && <WaterfallPanel {...ctx} />}
      {tab === 'metrics' && <MetricsPanel {...ctx} />}
      {tab === 'glyphs' && <GlyphAuditPanel {...ctx} />}
      {tab === 'schedule' && <SchedulePanel {...ctx} navigate={navigate} />}
    </div>
  );
}

function MoodTags({ font }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const tags = font.mood_tags ?? [];
  const save = (next) => updateFont(font.id, { mood_tags: next });
  function add(e) {
    e.preventDefault();
    const tag = draft.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-');
    if (tag && !tags.includes(tag)) save([...tags, tag]);
    setDraft('');
  }
  return (
    <form onSubmit={add} className="mt-2 flex flex-wrap items-center gap-1">
      {tags.map((tag) => (
        <button
          key={tag}
          type="button"
          onClick={() => save(tags.filter((x) => x !== tag))}
          title={t('inspector.remove_tag')}
          className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-600 hover:bg-rose-50 hover:text-rose-700 hover:line-through"
        >
          #{tag}
        </button>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={t('inspector.add_tag')}
        className="h-6 w-28 rounded-full border border-dashed border-zinc-300 px-2 text-[11px] focus:border-zinc-500 focus:outline-none"
      />
    </form>
  );
}
