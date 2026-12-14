import { useEffect, useMemo, useState } from 'react';
import { Search, FileType2, Filter, X, Plus, Layers } from 'lucide-react';
import { useEntity, useFontPreview } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { STAGE_STATUS } from '../data/schema.js';
import { scheduleHealth } from '../utils/schedule.js';
import { PageHeader, StageBadge, HealthBadge, CATEGORY_FALLBACK, cx, Empty, Button } from '../components/ui.jsx';
import UploadXrayButton from '../components/UploadXrayButton.jsx';
import FontInspector from '../components/inspector/FontInspector.jsx';
import QuickJump from '../components/QuickJump.jsx';
import AddFontDialog from '../components/catalog/AddFontDialog.jsx';
import { PRESET_CATEGORIES, customCategories, categoryLabel } from '../data/categories.js';

export default function FontCatalog({ fontId, view, navigate }) {
  const { t } = useI18n();
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('ALL');
  const [mood, setMood] = useState('ALL');
  const [stage, setStage] = useState('ALL');
  const [adding, setAdding] = useState(false);

  const customs = useMemo(() => customCategories(fonts), [fonts]);
  const categoryCounts = useMemo(() => {
    const m = new Map();
    for (const f of fonts) m.set(f.category, (m.get(f.category) ?? 0) + 1);
    return m;
  }, [fonts]);
  // Filter kategori kustom yang sudah tidak dipakai lagi → kembali ke Semua.
  useEffect(() => {
    if (category !== 'ALL' && !PRESET_CATEGORIES.includes(category) && !customs.includes(category)) setCategory('ALL');
  }, [category, customs]);

  const allMoods = useMemo(() => [...new Set(fonts.flatMap((f) => f.mood_tags ?? []))].sort(), [fonts]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return fonts
      .filter((f) => {
        const haystack = [f.name, f.tracking_code, f.family_name, f.designer, ...(f.styles ?? []).map((s) => s.name)];
        if (term && !haystack.some((v) => String(v ?? '').toLowerCase().includes(term))) return false;
        if (category !== 'ALL' && f.category !== category) return false;
        if (mood !== 'ALL' && !(f.mood_tags ?? []).includes(mood)) return false;
        if (stage !== 'ALL' && f.stage_status !== stage) return false;
        return true;
      })
      .sort((a, b) => a.tracking_code.localeCompare(b.tracking_code));
  }, [fonts, q, category, mood, stage]);

  const selected = fonts.find((f) => f.id === fontId) ?? null;
  const select = (id, tab = null) => navigate('catalog', id, tab);
  const anyFilter = q || category !== 'ALL' || mood !== 'ALL' || stage !== 'ALL';

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        index={2}
        title={t('nav.catalog')}
        subtitle={t('catalog.subtitle')}
        actions={
          <>
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" /> {t('catalog.add_font')}
            </Button>
            <UploadXrayButton onDone={(f) => select(f.id)} />
          </>
        }
      />
      <AddFontDialog open={adding} onClose={() => setAdding(false)} onCreated={(f) => select(f.id, 'details')} />

      <div className="flex min-h-0 flex-1">
        {/* --- Katalog --- */}
        <div className="w-80 shrink-0 border-r border-line bg-panel">
          <div className="space-y-3 border-b border-line-soft p-4">
            <label className="relative block">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-4" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t('catalog.search')}
                className="h-9 w-full rounded-lg border border-line-strong bg-panel-2 pr-3 pl-9 text-sm focus:border-line-bright focus:bg-panel focus:outline-none"
              />
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={cx('h-8 w-full rounded-md border bg-panel px-2 text-xs', category === 'ALL' ? 'border-line-strong' : 'border-chrome font-medium')}
              aria-label={t('field.category')}
            >
              <option value="ALL">{t('catalog.all_categories')}</option>
              <optgroup label={t('category.group_preset')}>
                {PRESET_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {categoryLabel(c, t)} ({categoryCounts.get(c) ?? 0})
                  </option>
                ))}
              </optgroup>
              {customs.length > 0 && (
                <optgroup label={t('category.group_custom')}>
                  {customs.map((c) => (
                    <option key={c} value={c}>
                      {c} ({categoryCounts.get(c) ?? 0})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <select value={mood} onChange={(e) => setMood(e.target.value)} className="h-8 rounded-md border border-line-strong bg-field px-2 text-xs" aria-label={t('field.mood_tags')}>
                <option value="ALL">{t('catalog.all_moods')}</option>
                {allMoods.map((m) => (
                  <option key={m} value={m}>
                    #{m}
                  </option>
                ))}
              </select>
              <select value={stage} onChange={(e) => setStage(e.target.value)} className="h-8 rounded-md border border-line-strong bg-field px-2 text-xs" aria-label={t('field.stage')}>
                <option value="ALL">{t('catalog.all_stages')}</option>
                {STAGE_STATUS.map((s) => (
                  <option key={s} value={s}>
                    {t(`stage.${s}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between text-[11px] text-ink-3">
              <span className="flex items-center gap-1">
                <Filter className="size-3" /> {t('catalog.count', { shown: filtered.length, total: fonts.length })}
              </span>
              {anyFilter && (
                <button
                  className="flex cursor-pointer items-center gap-0.5 transition-colors duration-180 hover:text-ink"
                  onClick={() => {
                    setQ('');
                    setCategory('ALL');
                    setMood('ALL');
                    setStage('ALL');
                  }}
                >
                  <X className="size-3" /> {t('common.reset')}
                </button>
              )}
            </div>
          </div>
          <ul className="divide-y divide-line-soft">
            {filtered.map((f) => {
              const h = scheduleHealth(f, releases);
              return (
                <li key={f.id}>
                  <button
                    onClick={() => select(f.id)}
                    className={cx('relative w-full cursor-pointer px-4 py-3 text-left transition-colors duration-180', f.id === fontId ? 'bg-steel shadow-[inset_2px_0_0_var(--color-lime-400)]' : 'hover:bg-panel-2')}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-ink-3">{f.tracking_code}</span>
                      <StageBadge status={f.stage_status} />
                    </div>
                    <p className="mt-1 truncate text-sm font-semibold text-ink">{f.name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink-3">
                      <span className="rounded bg-steel px-1.5 py-0.5 font-medium text-ink-2">{categoryLabel(f.category, t)}</span>
                      <span className="flex items-center gap-0.5" title={(f.styles ?? []).map((s) => s.name).join(', ')}>
                        <Layers className="size-3" /> {(f.styles?.length ? t('catalog.styles_count', { count: f.styles.length }) : t('styles.empty_short'))}
                      </span>
                      {f.current_version && <span>v{f.current_version}</span>}
                      {f.has_binary && (
                        <span className="flex items-center gap-0.5 text-emerald-400">
                          <FileType2 className="size-3" /> {t('catalog.file')}
                        </span>
                      )}
                    </div>
                    {h.health !== 'NO_DATE' && (
                      <div className="mt-1.5">
                        <HealthBadge health={h.health} days={h.days_to_launch} />
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
            {filtered.length === 0 && <li className="p-6 text-center text-sm text-ink-3">{t('catalog.no_match')}</li>}
          </ul>
        </div>

        {/* --- Inspector / overview --- */}
        <div className="min-w-0 flex-1 p-6">
          {selected ? (
            <FontInspector key={selected.id} font={selected} initialTab={view} navigate={navigate} />
          ) : fontId ? (
            <Empty icon={Search} title={t('catalog.not_found')} />
          ) : (
            <Overview fonts={filtered} total={fonts.length} onSelect={select} navigate={navigate} onReset={() => { setQ(''); setCategory('ALL'); setMood('ALL'); setStage('ALL'); }} onAdd={() => setAdding(true)} />
          )}
        </div>
      </div>
    </div>
  );
}

function Overview({ fonts, total, onSelect, navigate, onReset, onAdd }) {
  const { t } = useI18n();
  if (!total)
    return (
      <Empty
        icon={FileType2}
        title={t('release.no_fonts')}
        action={
          <Button size="sm" variant="accent" onClick={onAdd}>
            <Plus className="size-3.5" aria-hidden="true" /> {t('catalog.add_font')}
          </Button>
        }
      >
        {t('catalog.empty_hint')}
      </Empty>
    );
  if (!fonts.length)
    return (
      <Empty
        icon={Search}
        title={t('catalog.no_match')}
        action={
          <Button size="sm" onClick={onReset}>
            <X className="size-3.5" aria-hidden="true" /> {t('empty.reset_filters')}
          </Button>
        }
      >
        {t('empty.filters_hint')}
      </Empty>
    );
  return (
    <div>
      <p className="mb-4 text-sm text-ink-3">{t('catalog.overview_hint')}</p>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {fonts.map((f) => (
          <CatalogCard key={f.id} font={f} onSelect={onSelect} navigate={navigate} />
        ))}
      </div>
      <p className="mt-4 text-[11px] text-ink-4">{t('catalog.thumb_note')}</p>
    </div>
  );
}

/** Fallback preview bila file font belum ada / belum dimuat / gagal dimuat. */
const PREVIEW_FALLBACK = CATEGORY_FALLBACK.Sans; // ui-sans-serif, system-ui, "Helvetica Neue", Arial, sans-serif

/** Style yang mewakili font di thumbnail: Regular (400, tegak) bila punya file, lalu style tegak terdekat ke 400. */
function previewStyle(font) {
  const withFile = (font.styles ?? []).filter((s) => s.binary_key);
  if (!withFile.length) return null;
  const score = (s) => (s.italic ? 1000 : 0) + Math.abs((Number(s.weight) || 400) - 400);
  return withFile.reduce((best, s) => (score(s) < score(best) ? s : best));
}

function CatalogCard({ font: f, onSelect, navigate }) {
  const { t } = useI18n();
  const style = previewStyle(f);
  const { ref, preview } = useFontPreview(style?.binary_key);
  const real = preview?.status === 'ready' && preview.cssFamily;
  const loading = !!style && (!preview || preview.status === 'loading');
  const failed = preview?.status === 'error';
  const fontFamily = real ? `"${preview.cssFamily}", ${PREVIEW_FALLBACK}` : PREVIEW_FALLBACK;
  return (
    <div className="group min-w-0 overflow-hidden rounded-xl border border-line bg-panel shadow-sm transition-[border-color,box-shadow] duration-180 hover:border-line-bright hover:shadow-md">
      <button type="button" onClick={() => onSelect(f.id)} className="block w-full cursor-pointer text-left">
        <div
          ref={ref}
          className="relative flex h-32 items-center overflow-hidden border-b border-line-soft bg-forge px-5 text-4xl leading-tight text-ink"
          style={{ fontFamily }}
          aria-busy={loading || undefined}
          data-preview={real ? 'file' : loading ? 'loading' : failed ? 'error' : 'fallback'}
          title={real ? style?.file_name ?? style?.name : failed ? t('catalog.thumb_failed') : undefined}
        >
          <span className={cx('truncate transition-opacity duration-180', loading && 'opacity-40')}>{f.name}</span>
          {(loading || failed) && (
            <span className="absolute top-2 right-3 font-sans text-[10px] font-medium tracking-wide text-ink-4 uppercase" style={{ fontFamily: PREVIEW_FALLBACK }}>
              {loading ? t('catalog.thumb_loading') : t('catalog.thumb_failed')}
            </span>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
          <div className="min-w-0">
            <p className="truncate font-mono text-[11px] text-ink-3">
              {f.tracking_code} · {categoryLabel(f.category, t)} · {(f.styles?.length ? t('catalog.styles_count', { count: f.styles.length }) : t('styles.empty_short'))}
            </p>
            <p className="truncate text-sm font-semibold">{f.name}</p>
          </div>
          <StageBadge status={f.stage_status} />
        </div>
      </button>
      <QuickJump font={f} navigate={navigate} compact className="border-t border-line-soft px-4 py-2" />
    </div>
  );
}
