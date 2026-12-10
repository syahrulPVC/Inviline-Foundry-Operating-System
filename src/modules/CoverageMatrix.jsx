import { useMemo, useState } from 'react';
import { Languages, Grid3x3, ListTodo, StickyNote, ScanSearch, PackageCheck, Plus, Trash2, Info, TriangleAlert, LibraryBig } from 'lucide-react';
import { useEntity } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { useToast } from '../components/Toaster.jsx';
import { PageHeader, Card, Empty, StageBadge, Stat, Button, cx } from '../components/ui.jsx';
import { ProgressBar, FontPicker } from '../components/release/shared.jsx';
import { useFocusFont, rememberFocus } from './ListingVault.jsx';
import {
  COVERAGE_BLOCKS,
  BLOCK_STATUS,
  LANGUAGES,
  REGIONS,
  LANGUAGE_STATUS,
  PRIORITY_LEVELS,
  READINESS,
  analyzeFont,
  setBlockStatus,
  setLanguageStatus,
  setCoverageNote,
  addPriorityGlyphs,
  togglePriorityGlyph,
  removePriorityGlyph,
  normalizeChars,
} from '../services/coverageService.js';

const CELL = {
  COMPLETE: 'bg-emerald-500/15 text-emerald-200 ring-emerald-500/30',
  PARTIAL: 'bg-amber-500/15 text-amber-200 ring-amber-500/30',
  MISSING: 'bg-rose-500/15 text-rose-200 ring-rose-500/30',
  NA: 'bg-steel text-ink-4 ring-line-strong',
  NO_DATA: 'bg-transparent text-ink-4 ring-line-soft',
};

export const READINESS_META = {
  READY: 'bg-emerald-500/10 text-emerald-200 ring-emerald-500/30',
  GAPS: 'bg-amber-500/10 text-amber-200 ring-amber-500/30',
  CRITICAL: 'bg-rose-500/10 text-rose-200 ring-rose-500/30',
  NO_DATA: 'bg-steel text-ink-3 ring-line-strong',
};

const LANG_META = {
  SUPPORTED: 'bg-emerald-500/10 text-emerald-200 ring-emerald-500/30',
  PARTIAL: 'bg-amber-500/10 text-amber-200 ring-amber-500/30',
  PLANNED: 'bg-sky-500/10 text-sky-200 ring-sky-500/30',
  NOT_PLANNED: 'bg-steel text-ink-4 ring-line-strong',
  UNVERIFIED: 'bg-violet-500/10 text-violet-200 ring-violet-500/30',
  NO_DATA: 'bg-steel text-ink-3 ring-line-strong',
};

const LEVEL_META = {
  HIGH: 'bg-rose-500/15 text-rose-200',
  MEDIUM: 'bg-amber-500/15 text-amber-200',
  LOW: 'bg-steel text-ink-3',
};

const pill = 'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset';
const selectCls =
  'h-7 min-w-0 cursor-pointer rounded-md border border-line-strong bg-field px-1.5 text-xs text-ink transition-colors duration-180 hover:border-line-bright focus:border-line-bright focus:outline-none';
const inputCls =
  'h-8 w-full min-w-0 rounded-md border border-line-strong bg-field px-2 text-sm text-ink transition-colors duration-180 placeholder:text-ink-4 hover:border-line-bright focus:border-line-bright focus:outline-none';

function ReadinessBadge({ state }) {
  const { t } = useI18n();
  return <span className={cx(pill, READINESS_META[state])}>{t(`glyphcov.ready_${state}`)}</span>;
}

export default function CoverageMatrix({ fontId, navigate }) {
  const { t } = useI18n();
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const { sorted, font } = useFocusFont(fontId, fonts);
  const [filter, setFilter] = useState('ALL');
  const [gapBlock, setGapBlock] = useState('ANY');

  const rows = useMemo(() => sorted.map((f) => ({ font: f, a: analyzeFont(f, releases) })), [sorted, releases]);
  const counts = Object.fromEntries(READINESS.map((s) => [s, rows.filter((r) => r.a.readiness === s).length]));
  const scored = rows.filter((r) => r.a.pct != null);
  const avg = scored.length ? Math.round(scored.reduce((a, r) => a + r.a.pct, 0) / scored.length) : null;
  const openTotal = rows.reduce((a, r) => a + r.a.openPriority, 0);
  const openHigh = rows.reduce((a, r) => a + r.a.openHigh, 0);

  const shown = rows.filter(
    (r) =>
      (filter === 'ALL' || r.a.readiness === filter) &&
      (gapBlock === 'ANY' || (gapBlock === 'ANY_GAP' ? r.a.gaps.length > 0 : r.a.gaps.includes(gapBlock))),
  );
  const current = rows.find((r) => r.font.id === font?.id) ?? null;

  const pick = (id) => {
    rememberFocus(id);
    navigate('coverage', id);
  };

  return (
    <div>
      <PageHeader
        index={10}
        title={t('sidebar.item_coverage')}
        subtitle={t('glyphcov.subtitle')}
        actions={font && <FontPicker fonts={sorted} value={font.id} onChange={pick} label={t('release.pick_font')} />}
      />
      <div className="space-y-6 p-8">
        {!font ? (
          <Empty
            icon={Languages}
            title={t('release.no_fonts')}
            action={
              <Button size="sm" onClick={() => navigate('catalog')}>
                <LibraryBig className="size-3.5" aria-hidden="true" /> {t('empty.open_catalog')}
              </Button>
            }
          >
            {t('release.no_fonts_hint')}
          </Empty>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              <Stat label={t('glyphcov.stat_avg')} value={avg == null ? '—' : `${avg}%`} tone="sky" hint={t('glyphcov.stat_avg_hint', { n: scored.length, total: rows.length })} />
              <Stat label={t('glyphcov.ready_READY')} value={counts.READY} tone="emerald" hint={t('glyphcov.stat_ready_hint')} />
              <Stat label={t('glyphcov.stat_gaps')} value={counts.GAPS + counts.CRITICAL} tone="amber" hint={t('glyphcov.stat_gaps_hint', { critical: counts.CRITICAL, nodata: counts.NO_DATA })} />
              <Stat label={t('glyphcov.stat_priority')} value={openTotal} tone="rose" hint={t('glyphcov.stat_priority_hint', { n: openHigh })} />
            </div>

            <Card
              title={t('glyphcov.matrix_title')}
              icon={Grid3x3}
              bodyClassName="p-0"
              actions={
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <div className="flex flex-wrap justify-end gap-1" role="tablist" aria-label={t('glyphcov.filter_readiness')}>
                    {['ALL', ...READINESS].map((s) => (
                      <button
                        key={s}
                        role="tab"
                        aria-selected={filter === s}
                        onClick={() => setFilter(s)}
                        className={cx(
                          'cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors duration-180',
                          filter === s ? 'bg-steel-2 text-ink ring-1 ring-line-strong' : 'text-ink-3 hover:bg-panel-2 hover:text-ink',
                        )}
                      >
                        {s === 'ALL' ? t('common.all') : t(`glyphcov.ready_${s}`)}
                        <span className="ml-1 font-mono text-[10px] text-ink-4 tabular-nums">{s === 'ALL' ? rows.length : counts[s]}</span>
                      </button>
                    ))}
                  </div>
                  <select value={gapBlock} onChange={(e) => setGapBlock(e.target.value)} aria-label={t('glyphcov.filter_gap')} title={t('glyphcov.filter_gap')} className={selectCls}>
                    <option value="ANY">{t('glyphcov.gap_any')}</option>
                    <option value="ANY_GAP">{t('glyphcov.gap_some')}</option>
                    {COVERAGE_BLOCKS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {t('glyphcov.gap_in', { block: t(`glyphcov.block_${b.id}`) })}
                      </option>
                    ))}
                  </select>
                </div>
              }
            >
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] table-fixed text-left text-xs">
                  <thead className="border-b border-line bg-panel-2 text-[10.5px] font-medium tracking-wider text-ink-3 uppercase">
                    <tr>
                      <th className="px-4 py-2 font-medium">{t('glyphcov.col_font')}</th>
                      {COVERAGE_BLOCKS.map((b) => (
                        <th key={b.id} className="w-14 px-0.5 py-2 text-center font-medium" title={t(`glyphcov.block_${b.id}`)}>
                          {t(`glyphcov.block_${b.id}_short`)}
                        </th>
                      ))}
                      <th className="w-14 px-0.5 py-2 text-center font-medium" title={t('glyphcov.col_langs_hint')}>
                        {t('glyphcov.col_langs')}
                      </th>
                      <th className="w-[8.5rem] px-3 py-2 font-medium xl:w-40">{t('glyphcov.col_ready')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {shown.map(({ font: f, a }) => {
                      const active = f.id === font.id;
                      return (
                        <tr
                          key={f.id}
                          onClick={() => pick(f.id)}
                          aria-current={active ? 'true' : undefined}
                          className={cx(
                            'cursor-pointer transition-colors duration-180',
                            active ? 'bg-steel-2/70 shadow-[inset_2px_0_0_var(--color-lime-400)]' : 'hover:bg-panel-2',
                          )}
                        >
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                pick(f.id);
                              }}
                              className="flex w-full min-w-0 cursor-pointer items-center gap-2 text-left"
                            >
                              <span className="shrink-0 font-mono text-[11px] text-lime-400">{f.tracking_code}</span>
                              <span className="min-w-0 truncate text-sm text-ink">{f.name}</span>
                              {a.openHigh > 0 && (
                                <span className="shrink-0 rounded bg-rose-500/15 px-1 font-mono text-[10px] text-rose-200" title={t('glyphcov.open_high', { n: a.openHigh })}>
                                  !{a.openHigh}
                                </span>
                              )}
                            </button>
                          </td>
                          {a.blocks.map((b) => (
                            <td key={b.id} className="px-0.5 py-2.5 text-center">
                              <span
                                title={`${t(`glyphcov.block_${b.id}`)} · ${t(`glyphcov.bstatus_${b.status}`)}${b.manual !== 'AUTO' ? ` (${t('glyphcov.manual')})` : ''}`}
                                className={cx('inline-flex h-6 w-11 items-center justify-center rounded font-mono text-[10.5px] tabular-nums ring-1 ring-inset', CELL[b.status], b.manual !== 'AUTO' && 'italic')}
                              >
                                {b.status === 'NA' ? 'N/A' : b.pct == null ? '—' : `${b.pct}%`}
                              </span>
                            </td>
                          ))}
                          <td className="px-0.5 py-2.5 text-center font-mono text-[11px] text-ink-2 tabular-nums" title={t('glyphcov.col_langs_hint')}>
                            {a.supported}/{LANGUAGES.length}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2" title={a.pct == null ? undefined : `${a.pct}%`}>
                              <span className="hidden w-9 shrink-0 xl:inline text-right font-mono text-[11px] text-ink-2 tabular-nums">{a.pct == null ? '—' : `${a.pct}%`}</span>
                              <ReadinessBadge state={a.readiness} />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {!shown.length && (
                      <tr>
                        <td colSpan={COVERAGE_BLOCKS.length + 3} className="px-4 py-6 text-center text-xs text-ink-4">
                          {t('glyphcov.filter_empty')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line-soft px-4 py-2.5 text-[11px] text-ink-4">
                {['COMPLETE', 'PARTIAL', 'MISSING', 'NA', 'NO_DATA'].map((s) => (
                  <span key={s} className="flex items-center gap-1.5">
                    <span className={cx('size-2.5 rounded-sm ring-1 ring-inset', CELL[s])} aria-hidden="true" />
                    {t(`glyphcov.bstatus_${s}`)}
                  </span>
                ))}
                <span className="italic">{t('glyphcov.legend_manual')}</span>
              </div>
            </Card>

            {current && <CoverageDetail key={font.id} font={current.font} a={current.a} navigate={navigate} />}
          </>
        )}
      </div>
    </div>
  );
}

function CoverageDetail({ font, a, navigate }) {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <div className="metal-panel flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-line bg-panel px-4 py-3">
        <div className="flex min-w-[18rem] flex-1 flex-wrap items-center gap-2.5">
          <span className="shrink-0 rounded bg-forge px-2 py-0.5 font-mono text-xs font-semibold text-lime-400 ring-1 ring-line-strong">{font.tracking_code}</span>
          <span className="min-w-0 truncate font-display text-lg font-semibold">{font.name}</span>
          <StageBadge status={font.stage_status} />
          <ReadinessBadge state={a.readiness} />
          {a.pct != null && <span className="font-mono text-xs text-ink-2 tabular-nums">{a.pct}%</span>}
          <span className="basis-full text-[11px] text-ink-4">{a.hasData ? t('glyphcov.source_xray', { n: a.styleCount }) : t('glyphcov.source_none')}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => navigate('catalog', font.id, 'glyphs')}>
            <ScanSearch className="size-3.5" aria-hidden="true" /> {t('glyphcov.open_lab')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => navigate('bundle', font.id)}>
            <PackageCheck className="size-3.5" aria-hidden="true" /> {t('glyphcov.open_bundle')}
          </Button>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <BlocksCard font={font} a={a} />
          <LanguagesCard font={font} a={a} />
        </div>
        <div className="min-w-0 space-y-6">
          <PriorityCard font={font} a={a} />
          <NoteCard font={font} note={a.plan.note} />
        </div>
      </div>
    </div>
  );
}

function BlocksCard({ font, a }) {
  const { t } = useI18n();
  return (
    <Card title={t('glyphcov.blocks_title')} icon={Grid3x3} bodyClassName="p-0" actions={<span className="font-mono text-[11px] text-ink-4 tabular-nums">{a.pct == null ? '—' : `${a.pct}%`}</span>}>
      <ul className="divide-y divide-line-soft">
        {a.blocks.map((b) => (
          <li key={b.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
                {t(`glyphcov.block_${b.id}`)}
                <span className={cx(pill, CELL[b.status])}>{t(`glyphcov.bstatus_${b.status}`)}</span>
              </p>
              <p className="mt-0.5 text-[11.5px] text-ink-4">{t(`glyphcov.block_${b.id}_hint`)}</p>
              <p className="mt-1 text-[11px] text-ink-3">
                {b.auto == null ? t('glyphcov.auto_none') : t('glyphcov.auto_value', { pct: b.auto })}
              </p>
            </div>
            <select
              value={b.manual}
              onChange={(e) => setBlockStatus(font.id, b.id, e.target.value)}
              aria-label={t('glyphcov.override_for', { block: t(`glyphcov.block_${b.id}`) })}
              className={selectCls}
            >
              {BLOCK_STATUS.map((s) => (
                <option key={s} value={s}>
                  {t(`glyphcov.bset_${s}`)}
                </option>
              ))}
            </select>
            <ProgressBar pct={b.pct ?? 0} className="col-span-2" tone={b.status === 'NA' || b.pct == null ? 'steel' : undefined} label={t(`glyphcov.block_${b.id}`)} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function LanguagesCard({ font, a }) {
  const { t } = useI18n();
  return (
    <Card
      title={t('glyphcov.langs_title')}
      icon={Languages}
      bodyClassName="p-0"
      actions={
        <span className="font-mono text-[11px] text-ink-4 tabular-nums">
          {a.supported}/{LANGUAGES.length}
        </span>
      }
    >
      {REGIONS.map((region) => {
        const langs = a.languages.filter((l) => l.region === region);
        if (!langs.length) return null;
        return (
          <section key={region} className="border-b border-line-soft last:border-b-0" aria-labelledby={`rg-${region}`}>
            <h4 id={`rg-${region}`} className="bg-panel-2/60 px-4 py-2 text-[11px] font-semibold tracking-wider text-ink-3 uppercase">
              {t(`glyphcov.region_${region}`)}
            </h4>
            <ul className="divide-y divide-line-soft">
              {langs.map((l) => {
                const def = LANGUAGES.find((x) => x.id === l.id);
                const detail =
                  l.manual === 'AUTO' && l.auto.missing.length
                    ? t('glyphcov.lang_missing', { list: l.auto.missing.join(' ') })
                    : l.manual === 'AUTO' && l.auto.unverified.length
                      ? t('glyphcov.lang_unverified', { n: l.auto.unverified.length })
                      : null;
                return (
                  <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
                        {t(`glyphcov.lang_${l.id}`)}
                        <span className={cx(pill, LANG_META[l.status])}>{t(`glyphcov.lstatus_${l.status}`)}</span>
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-ink-4" title={def.chars || t('glyphcov.lang_basic_only')}>
                        {def.chars || t('glyphcov.lang_basic_only')}
                      </p>
                      {detail && <p className="mt-0.5 text-[11px] text-amber-300">{detail}</p>}
                    </div>
                    <select
                      value={l.manual}
                      onChange={(e) => setLanguageStatus(font.id, l.id, e.target.value)}
                      aria-label={t('glyphcov.lang_status_for', { lang: t(`glyphcov.lang_${l.id}`) })}
                      className={selectCls}
                    >
                      {LANGUAGE_STATUS.map((s) => (
                        <option key={s} value={s}>
                          {t(`glyphcov.lset_${s}`)}
                        </option>
                      ))}
                    </select>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </Card>
  );
}

function PriorityCard({ font, a }) {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const [chars, setChars] = useState('');
  const [level, setLevel] = useState('HIGH');
  const [note, setNote] = useState('');
  const manual = [...a.plan.priority].sort((x, y) => Number(x.done) - Number(y.done) || PRIORITY_LEVELS.indexOf(x.level) - PRIORITY_LEVELS.indexOf(y.level));
  const clean = normalizeChars(chars);

  function add(e) {
    e?.preventDefault();
    if (!clean) return;
    addPriorityGlyphs(font.id, { chars: clean, level, note });
    setChars('');
    setNote('');
    toast(t('glyphcov.priority_added', { chars: clean }), 'success');
  }

  function addToVerify() {
    addPriorityGlyphs(font.id, { chars: a.toVerify, level: 'MEDIUM', note: t('glyphcov.verify_note') });
    toast(t('glyphcov.priority_added', { chars: a.toVerify }), 'success');
  }

  return (
    <Card
      title={t('glyphcov.priority_title')}
      icon={ListTodo}
      bodyClassName="p-0"
      actions={<span className={cx('font-mono text-[11px] tabular-nums', a.openHigh ? 'text-rose-300' : 'text-ink-4')}>{t('glyphcov.open_count', { n: a.openPriority })}</span>}
    >
      <form onSubmit={add} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-line-soft px-4 py-3">
        <input
          value={chars}
          onChange={(e) => setChars(e.target.value)}
          placeholder={t('glyphcov.chars_placeholder')}
          aria-label={t('glyphcov.chars_label')}
          className={cx(inputCls, 'font-mono')}
        />
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label={t('glyphcov.level_label')} className={cx(selectCls, 'h-8')}>
          {PRIORITY_LEVELS.map((l) => (
            <option key={l} value={l}>
              {t(`glyphcov.level_${l}`)}
            </option>
          ))}
        </select>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('glyphcov.note_placeholder_short')} aria-label={t('glyphcov.priority_note')} className={inputCls} />
        <Button type="submit" size="sm" variant="accent" className="h-8" disabled={!clean}>
          <Plus className="size-3.5" aria-hidden="true" /> {t('common.add')}
        </Button>
      </form>

      {a.toVerify && (
        <div className="flex items-start gap-2 border-b border-line-soft bg-violet-500/5 px-4 py-2.5 text-[11.5px] text-violet-200">
          <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {t('glyphcov.verify_hint')} <span className="font-mono break-all text-ink-2">{a.toVerify}</span>
          </span>
          <button type="button" onClick={addToVerify} className="shrink-0 cursor-pointer rounded-md px-1.5 py-0.5 text-[11px] font-medium text-violet-200 ring-1 ring-violet-500/30 transition-colors duration-180 hover:bg-violet-500/15">
            {t('glyphcov.verify_add')}
          </button>
        </div>
      )}

      <div className="max-h-[460px] overflow-y-auto">
        <p className="bg-panel-2/60 px-4 py-2 text-[11px] font-semibold tracking-wider text-ink-3 uppercase">{t('glyphcov.priority_manual')}</p>
        <ul className="divide-y divide-line-soft">
          {manual.map((p) => (
            <li key={p.id} className="flex items-start gap-3 px-4 py-2.5">
              <input
                type="checkbox"
                checked={!!p.done}
                onChange={(e) => togglePriorityGlyph(font.id, p.id, e.target.checked)}
                aria-label={t('glyphcov.mark_done', { chars: p.chars })}
                className="mt-1 size-4 shrink-0 cursor-pointer accent-lime-400"
              />
              <div className="min-w-0 flex-1">
                <p className={cx('font-mono text-base break-all transition-colors duration-180', p.done ? 'text-ink-4 line-through' : 'text-ink')}>{p.chars}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-4">
                  <span className={cx('rounded px-1.5 py-px font-medium', LEVEL_META[p.level])}>{t(`glyphcov.level_${p.level}`)}</span>
                  {p.note && <span className="min-w-0 break-words text-ink-3">{p.note}</span>}
                  <span>{p.done ? t('glyphcov.done_at', { when: fmtDate(p.done_at) }) : fmtDate(p.created_at)}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => removePriorityGlyph(font.id, p.id)}
                title={t('common.delete')}
                aria-label={t('common.delete')}
                className="shrink-0 cursor-pointer rounded-md p-1 text-ink-4 transition-colors duration-180 hover:bg-rose-500/15 hover:text-rose-300"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
          {!manual.length && <li className="px-4 py-4 text-center text-xs text-ink-4">{t('glyphcov.priority_manual_empty')}</li>}
        </ul>

        <p className="bg-panel-2/60 px-4 py-2 text-[11px] font-semibold tracking-wider text-ink-3 uppercase">{t('glyphcov.priority_auto')}</p>
        {a.autoPriority.length ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2 p-4">
            {a.autoPriority.slice(0, 120).map((m) => (
              <li
                key={m.char}
                title={[m.unicode, t(`coverage.${m.group}`), m.styles.join(', '), m.langs.map((id) => t(`glyphcov.lang_${id}`)).join(', ')].filter(Boolean).join(' · ')}
                className="flex flex-col items-center rounded-lg bg-panel-2 px-2 py-2 ring-1 ring-line-soft"
              >
                <span className="font-mono text-xl leading-none text-ink">{m.char === ' ' ? '␠' : m.char}</span>
                <span className="mt-1 font-mono text-[10px] text-ink-4">{m.unicode}</span>
                <span className={cx('mt-1 rounded px-1 text-[10px] font-medium', LEVEL_META[m.level])}>{t(`glyphcov.level_${m.level}`)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex items-center justify-center gap-1.5 px-4 py-4 text-center text-xs text-ink-4">
            {!a.hasData && <TriangleAlert className="size-3.5 text-amber-300" aria-hidden="true" />}
            {a.hasData ? t('glyphcov.priority_auto_empty') : t('glyphcov.priority_auto_nodata')}
          </p>
        )}
      </div>
    </Card>
  );
}

function NoteCard({ font, note: stored }) {
  const { t } = useI18n();
  const toast = useToast();
  const [note, setNote] = useState(stored);
  const dirty = note !== stored;
  return (
    <Card title={t('glyphcov.note_title')} icon={StickyNote}>
      <textarea
        rows={4}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={t('glyphcov.note_placeholder')}
        aria-label={t('glyphcov.note_title')}
        className="w-full min-w-0 rounded-lg border border-line-strong bg-field px-3 py-2 text-sm text-ink transition-colors duration-180 placeholder:text-ink-4 hover:border-line-bright focus:border-line-bright focus:outline-none"
      />
      <div className="mt-2 flex justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={!dirty} onClick={() => setNote(stored)}>
          {t('common.discard')}
        </Button>
        <Button
          size="sm"
          variant="accent"
          disabled={!dirty}
          onClick={() => {
            setCoverageNote(font.id, note.trim());
            setNote(note.trim());
            toast(t('glyphcov.note_saved'), 'success');
          }}
        >
          {t('common.save')}
        </Button>
      </div>
    </Card>
  );
}
