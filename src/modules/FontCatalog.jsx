import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Search, FileType2, Filter, X, Plus, ListChecks, LayoutGrid, Table2 } from 'lucide-react';
import storage from '../services/storageService.js';
import { useEntity } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { STAGE_STATUS } from '../data/schema.js';
import { scheduleHealth } from '../utils/schedule.js';
import { PageHeader, cx, Empty, Button } from '../components/ui.jsx';
import UploadXrayButton from '../components/UploadXrayButton.jsx';
import FontInspector from '../components/inspector/FontInspector.jsx';
import CatalogFontCard from '../components/CatalogFontCard.jsx';
import CatalogListItem from '../components/catalog/CatalogListItem.jsx';
import AddFontDialog from '../components/catalog/AddFontDialog.jsx';
import BulkBar from '../components/catalog/BulkEdit.jsx';
import { PRESET_CATEGORIES, customCategories, categoryLabel } from '../data/categories.js';

// Tampilan tabel (isi data langsung di sel) dimuat saat dibuka.
const InventoryTable = lazy(() => import('../components/catalog/InventoryTable.jsx'));
/** Tampilan terakhir (kartu/tabel) diingat, supaya kembali dari detail font tidak pindah tampilan. */
const LAYOUT_PREF = 'catalog_layout';

/** Nilai filter mood untuk font yang belum punya mood (mood asli selalu huruf kecil). */
const NO_MOOD = 'NONE';

export default function FontCatalog({ fontId, view, navigate }) {
  const { t } = useI18n();
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('ALL');
  const [mood, setMood] = useState('ALL');
  const [stage, setStage] = useState('ALL');
  const [adding, setAdding] = useState(false);
  const [marked, setMarked] = useState(null); // Set id font terpilih; null = bukan mode isi massal
  const lastMarked = useRef(null);
  // Rute: #/catalog/-/table, atau #/catalog/-/table-<kolom> untuk font yang kolomnya masih kosong.
  const tableRoute = !fontId && /^table(-|$)/.test(view ?? '');
  const [layout, setLayoutState] = useState(() => (storage.getPref(LAYOUT_PREF, 'cards') === 'table' ? 'table' : 'cards'));
  const [missing, setMissing] = useState(null);
  const setLayout = (next) => {
    setLayoutState(next);
    setMissing(null);
    setMarked(null);
    storage.setPref(LAYOUT_PREF, next);
  };
  useEffect(() => {
    if (!tableRoute) return;
    setLayout('table');
    setMissing(view.slice(6) || null);
  }, [tableRoute, view]); // eslint-disable-line react-hooks/exhaustive-deps
  const asTable = !fontId && fonts.length > 0 && (tableRoute || layout === 'table');
  const chooseLayout = (next) => {
    setLayout(next);
    if (tableRoute) navigate('catalog');
  };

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
        if (mood === NO_MOOD ? f.mood_tags?.length : mood !== 'ALL' && !(f.mood_tags ?? []).includes(mood)) return false;
        if (stage !== 'ALL' && f.stage_status !== stage) return false;
        return true;
      })
      .sort((a, b) => a.tracking_code.localeCompare(b.tracking_code));
  }, [fonts, q, category, mood, stage]);

  const selected = fonts.find((f) => f.id === fontId) ?? null;
  const select = (id, tab = null) => navigate('catalog', id, tab);
  const anyFilter = q || category !== 'ALL' || mood !== 'ALL' || stage !== 'ALL';
  const resetFilters = () => {
    setQ('');
    setCategory('ALL');
    setMood('ALL');
    setStage('ALL');
    setMissing(null);
    if (tableRoute) navigate('catalog');
  };

  // Mode isi massal: hanya font yang sedang tampil yang ikut diubah. Shift+klik memilih satu rentang.
  const chosen = marked ? filtered.filter((f) => marked.has(f.id)) : [];
  const toggleMark = (id, e) => {
    const ids = filtered.map((f) => f.id);
    const from = e?.shiftKey ? ids.indexOf(lastMarked.current) : -1;
    const to = ids.indexOf(id);
    const next = new Set(marked);
    if (from >= 0) ids.slice(Math.min(from, to), Math.max(from, to) + 1).forEach((x) => next.add(x));
    else if (!next.delete(id)) next.add(id);
    lastMarked.current = id;
    setMarked(next);
  };

  // Memilih font (dari kartu, daftar, atau tautan) → header Inspector langsung terlihat.
  // Pindah tab tidak menggulir. Instan & sebelum paint, supaya animasi panel (useHoloMotion)
  // menghitung posisi dari atas halaman.
  const rootRef = useRef(null);
  useLayoutEffect(() => {
    if (fontId) rootRef.current?.closest('main')?.scrollTo({ top: 0, behavior: 'instant' });
  }, [fontId]);

  // Satu set kontrol: bar sticky di atas grid katalog, atau kepala daftar di samping Inspector.
  const filters = (
    <div
      className={
        fontId
          ? 'space-y-3 border-b border-line-soft p-4'
          : 'sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-panel-solid px-6 py-3'
      }
    >
      <label className={cx('relative block', !fontId && 'min-w-56 flex-1')}>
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
        className={cx('rounded-md border bg-panel px-2 text-xs', fontId ? 'h-8 w-full' : 'h-9 w-44', category === 'ALL' ? 'border-line-strong' : 'border-chrome font-medium')}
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
      <div className={cx('grid grid-cols-2 gap-2', !fontId && 'w-72')}>
        <select value={mood} onChange={(e) => setMood(e.target.value)} className={cx('rounded-md border border-line-strong bg-field px-2 text-xs', fontId ? 'h-8' : 'h-9')} aria-label={t('field.mood_tags')}>
          <option value="ALL">{t('catalog.all_moods')}</option>
          <option value={NO_MOOD}>{t('bulk.no_mood')}</option>
          {allMoods.map((m) => (
            <option key={m} value={m}>
              #{m}
            </option>
          ))}
        </select>
        <select value={stage} onChange={(e) => setStage(e.target.value)} className={cx('rounded-md border border-line-strong bg-field px-2 text-xs', fontId ? 'h-8' : 'h-9')} aria-label={t('field.stage')}>
          <option value="ALL">{t('catalog.all_stages')}</option>
          {STAGE_STATUS.map((s) => (
            <option key={s} value={s}>
              {t(`stage.${s}`)}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center justify-between gap-3 text-[11px] text-ink-3">
        <span className="flex items-center gap-1">
          <Filter className="size-3" /> {t('catalog.count', { shown: filtered.length, total: fonts.length })}
        </span>
        {anyFilter && (
          <button
            className="flex cursor-pointer items-center gap-0.5 transition-colors duration-180 hover:text-ink"
            onClick={resetFilters}
          >
            <X className="size-3" /> {t('common.reset')}
          </button>
        )}
      </div>
      {marked && !fontId && <BulkBar chosen={chosen} shown={filtered} onSelect={(ids) => setMarked(new Set(ids))} onClose={() => setMarked(null)} />}
    </div>
  );

  return (
    <div ref={rootRef} className={cx('flex min-h-full flex-col', asTable && 'lg:h-full')}>
      <PageHeader
        index={2}
        title={t('nav.catalog')}
        subtitle={t('catalog.subtitle')}
        actions={
          <>
            {!fontId && fonts.length > 0 && (
              <div role="group" aria-label={t('catalog.layout')} className="flex rounded-lg p-0.5 ring-1 ring-line-strong">
                {[['cards', LayoutGrid], ['table', Table2]].map(([id, Icon]) => {
                  const on = (id === 'table') === asTable;
                  return (
                    <button key={id} type="button" aria-pressed={on} onClick={() => chooseLayout(id)} className={cx('flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium', on ? 'bg-steel text-ink' : 'text-ink-3 hover:text-ink')}>
                      <Icon className="size-3.5" aria-hidden="true" /> {t(`catalog.layout_${id}`)}
                    </button>
                  );
                })}
              </div>
            )}
            {!fontId && !asTable && !marked && fonts.length > 0 && (
              <Button onClick={() => setMarked(new Set())}>
                <ListChecks className="size-4" aria-hidden="true" /> {t('bulk.open')}
              </Button>
            )}
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" /> {t('catalog.add_font')}
            </Button>
            <UploadXrayButton onDone={(f) => select(f.id)} />
          </>
        }
      />
      <AddFontDialog open={adding} onClose={() => setAdding(false)} onCreated={(f) => select(f.id, 'details')} />

      {!fontId && filters}

      <div className="flex min-h-0 flex-1">
        {/* --- Daftar font (hanya di samping Inspector; di bawah md disembunyikan agar Inspector muat) --- */}
        {fontId && (
          <div className="hidden w-80 shrink-0 border-r border-line bg-panel md:block">
            {filters}
            <ul className="divide-y divide-line-soft">
              {filtered.map((f) => (
                <li key={f.id}>
                  <CatalogListItem font={f} active={f.id === fontId} health={scheduleHealth(f, releases)} onSelect={select} />
                </li>
              ))}
              {filtered.length === 0 && <li className="p-6 text-center text-sm text-ink-3">{t('catalog.no_match')}</li>}
            </ul>
          </div>
        )}

        {/* --- Inspector / overview --- */}
        <div className={cx('min-w-0 flex-1', asTable ? 'flex min-h-0 flex-col' : 'p-6')}>
          {asTable ? (
            <Suspense fallback={null}>
              <InventoryTable shown={filtered} filterKey={[q, category, mood, stage].join('\n')} missing={missing} onMissing={setMissing} onReset={resetFilters} navigate={navigate} />
            </Suspense>
          ) : selected ? (
            <FontInspector key={selected.id} font={selected} initialTab={view} navigate={navigate} />
          ) : fontId ? (
            <Empty icon={Search} title={t('catalog.not_found')} />
          ) : (
            <Overview fonts={filtered} total={fonts.length} onSelect={marked ? toggleMark : (id) => select(id)} marked={marked} navigate={navigate} onReset={resetFilters} onAdd={() => setAdding(true)} />
          )}
        </div>
      </div>
    </div>
  );
}

function Overview({ fonts, total, onSelect, marked, navigate, onReset, onAdd }) {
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
      <p className="mb-4 text-sm text-ink-3">{t(marked ? 'bulk.hint' : 'catalog.overview_hint')}</p>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {fonts.map((f) => (
          <CatalogFontCard key={f.id} font={f} onSelect={onSelect} navigate={navigate} selected={marked ? marked.has(f.id) : null} />
        ))}
      </div>
      <p className="mt-4 text-[11px] text-ink-4">{t('catalog.thumb_note')}</p>
    </div>
  );
}
