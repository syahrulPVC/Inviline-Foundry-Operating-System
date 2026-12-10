import { useMemo, useRef, useState } from 'react';
import { Radar, Plus, Pencil, Trash2, FileDown, FileUp, Search, TrendingUp, TrendingDown, Minus, ExternalLink, Sparkles, X, Layers } from 'lucide-react';
import { useEntity, usePrefValue } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { useToast } from '../components/Toaster.jsx';
import Dialog, { Field, inputCls } from '../components/Dialog.jsx';
import { PageHeader, Card, Empty, Stat, Button, cx } from '../components/ui.jsx';
import { ProgressBar } from '../components/release/shared.jsx';
import { listCategories, categoryLabel } from '../data/categories.js';
import {
  TREND_KINDS,
  MOMENTUM,
  TREND_PRIORITY,
  TREND_COVERAGE,
  SAMPLE_TRENDS,
  TREND_FILE_LIMIT,
  readTrends,
  saveTrend,
  removeTrend,
  patchTrend,
  analyzeTrends,
  downloadTrends,
  planTrendImport,
  applyTrendImport,
} from '../services/trendService.js';

const MOMENTUM_META = {
  RISING: { cls: 'bg-lime-400/10 text-lime-300 ring-lime-400/30', Icon: TrendingUp },
  STEADY: { cls: 'bg-sky-500/10 text-sky-200 ring-sky-500/30', Icon: Minus },
  COOLING: { cls: 'bg-steel text-ink-3 ring-line-strong', Icon: TrendingDown },
};
const COVERAGE_META = {
  COVERED: 'bg-emerald-500/10 text-emerald-200 ring-emerald-500/30',
  PIPELINE: 'bg-violet-500/10 text-violet-200 ring-violet-500/30',
  GAP: 'bg-rose-500/10 text-rose-200 ring-rose-500/30',
};
const PRIORITY_META = {
  HIGH: 'text-amber-300',
  MEDIUM: 'text-ink-2',
  LOW: 'text-ink-4',
};
const SORTS = ['opportunity', 'priority', 'momentum', 'name', 'updated'];
const RANK = { HIGH: 0, MEDIUM: 1, LOW: 2, RISING: 0, STEADY: 1, COOLING: 2 };

const pill = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset';
const selectCls =
  'h-8 min-w-0 max-w-[11rem] cursor-pointer rounded-md border border-line-strong bg-field px-2 text-xs text-ink transition-colors duration-180 hover:border-line-bright focus:border-line-bright focus:outline-none';
const iconBtn = 'shrink-0 cursor-pointer rounded-md p-1 text-ink-4 transition-colors duration-180';

export default function TrendRadar({ navigate }) {
  const { t, fmtMonth, fmtDate } = useI18n();
  const toast = useToast();
  const fonts = useEntity('fonts');
  const kits = useEntity('marketing_kits');
  const trends = usePrefValue(readTrends);
  const rows = useMemo(() => analyzeTrends(trends, fonts, kits), [trends, fonts, kits]);
  const categories = useMemo(() => listCategories(fonts), [fonts]);

  const [q, setQ] = useState('');
  const [kindF, setKindF] = useState('ALL');
  const [momF, setMomF] = useState('ALL');
  const [prioF, setPrioF] = useState('ALL');
  const [covF, setCovF] = useState('ALL');
  const [sort, setSort] = useState('opportunity');
  const [edit, setEdit] = useState(null); // null | {} | trend
  const [importPlan, setImportPlan] = useState(null);
  const fileRef = useRef(null);

  const term = q.trim().toLowerCase();
  const shown = rows
    .filter(
      (r) =>
        (kindF === 'ALL' || r.trend.kind === kindF) &&
        (momF === 'ALL' || r.trend.momentum === momF) &&
        (prioF === 'ALL' || r.trend.priority === prioF) &&
        (covF === 'ALL' || r.coverage === covF) &&
        (!term || [r.trend.name, r.trend.note, ...r.trend.keywords, ...r.trend.categories].some((s) => String(s).toLowerCase().includes(term))),
    )
    .sort((a, b) => {
      if (sort === 'priority') return RANK[a.trend.priority] - RANK[b.trend.priority] || b.opportunity - a.opportunity;
      if (sort === 'momentum') return RANK[a.trend.momentum] - RANK[b.trend.momentum] || b.opportunity - a.opportunity;
      if (sort === 'name') return a.trend.name.localeCompare(b.trend.name);
      if (sort === 'updated') return String(b.trend.updated_at).localeCompare(String(a.trend.updated_at));
      return b.opportunity - a.opportunity || a.trend.name.localeCompare(b.trend.name);
    });
  const filtered = kindF !== 'ALL' || momF !== 'ALL' || prioF !== 'ALL' || covF !== 'ALL' || !!term;
  const resetFilters = () => {
    setQ('');
    setKindF('ALL');
    setMomF('ALL');
    setPrioF('ALL');
    setCovF('ALL');
  };

  const count = (fn) => rows.filter(fn).length;
  const monthLabel = (p) => (p ? fmtMonth(new Date(`${p}-01T00:00:00`)) : null);

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > TREND_FILE_LIMIT) throw Object.assign(new Error('too large'), { code: 'IMPORT_SIZE' });
      const plan = planTrendImport(await file.text());
      if (!plan.trends.length) throw Object.assign(new Error('empty'), { code: 'IMPORT_EMPTY' });
      setImportPlan({ ...plan, fileName: file.name });
    } catch (err) {
      toast(t(`trends.err_${err.code ?? 'IMPORT_JSON'}`), 'error');
    }
  }

  function confirmImport() {
    applyTrendImport(importPlan);
    toast(t('trends.import_done', { n: importPlan.trends.length }), 'success');
    setImportPlan(null);
  }

  function exportNow() {
    const data = downloadTrends();
    toast(t('trends.export_done', { n: data.trends.length }), 'success');
  }

  function loadSamples() {
    for (const s of SAMPLE_TRENDS) {
      saveTrend({ ...s, id: `trd_sample_${s.id}`, name: t(`trends.sample_${s.id}_name`), note: t(`trends.sample_${s.id}_note`) });
    }
    toast(t('trends.samples_done', { n: SAMPLE_TRENDS.length }), 'success');
  }

  function remove(trend) {
    if (!window.confirm(t('trends.confirm_delete', { name: trend.name }))) return;
    removeTrend(trend.id);
    toast(t('trends.deleted'), 'info');
  }

  function pickCell(momentum, coverage) {
    const same = momF === momentum && covF === coverage;
    setMomF(same ? 'ALL' : momentum);
    setCovF(same ? 'ALL' : coverage);
  }

  return (
    <div>
      <PageHeader
        index={13}
        title={t('sidebar.item_trends')}
        subtitle={t('trends.subtitle')}
        actions={
          <>
            <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={onFile} />
            <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()} title={t('trends.import_hint')}>
              <FileUp className="size-3.5" aria-hidden="true" /> {t('trends.import')}
            </Button>
            <Button size="sm" onClick={exportNow} disabled={!trends.length} title={t('trends.export_hint')}>
              <FileDown className="size-3.5" aria-hidden="true" /> {t('trends.export')}
            </Button>
            <Button size="sm" variant="accent" onClick={() => setEdit({})}>
              <Plus className="size-3.5" aria-hidden="true" /> {t('trends.add')}
            </Button>
          </>
        }
      />
      <div className="space-y-6 p-8">
        {!trends.length ? (
          <Empty icon={Radar} title={t('trends.empty')}>
            <p>{t('trends.empty_hint')}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button size="sm" onClick={loadSamples}>
                <Sparkles className="size-3.5" aria-hidden="true" /> {t('trends.load_samples')}
              </Button>
              <Button size="sm" variant="accent" onClick={() => setEdit({})}>
                <Plus className="size-3.5" aria-hidden="true" /> {t('trends.add')}
              </Button>
            </div>
          </Empty>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              <Stat label={t('trends.stat_total')} value={rows.length} hint={t('trends.stat_total_hint', { n: count((r) => r.trend.priority === 'HIGH') })} />
              <Stat label={t('trends.stat_rising')} value={count((r) => r.trend.momentum === 'RISING')} tone="emerald" hint={t('trends.stat_rising_hint')} />
              <Stat label={t('trends.stat_gap')} value={count((r) => r.coverage === 'GAP')} tone="rose" hint={t('trends.stat_gap_hint', { n: count((r) => r.coverage === 'GAP' && r.trend.momentum === 'RISING') })} />
              <Stat label={t('trends.stat_covered')} value={count((r) => r.coverage === 'COVERED')} tone="sky" hint={t('trends.stat_covered_hint', { n: count((r) => r.coverage === 'PIPELINE') })} />
            </div>

            <Card title={t('trends.radar_title')} icon={Radar}>
              <p className="mb-3 text-xs text-ink-3">{t('trends.radar_hint')}</p>
              <div className="overflow-x-auto">
                <div className="grid min-w-[560px] grid-cols-[7.5rem_repeat(3,minmax(0,1fr))] gap-1.5">
                  <span />
                  {TREND_COVERAGE.map((c) => (
                    <span key={c} className="px-2 pb-1 text-[11px] font-semibold tracking-wider text-ink-4 uppercase">
                      {t(`trends.cov_${c}`)}
                    </span>
                  ))}
                  {MOMENTUM.map((m) => {
                    const { Icon } = MOMENTUM_META[m];
                    return (
                      <RadarRow key={m}>
                        <span className="flex items-center gap-1.5 px-1 text-xs font-medium text-ink-2">
                          <Icon className="size-3.5 text-ink-4" aria-hidden="true" />
                          {t(`trends.mom_${m}`)}
                        </span>
                        {TREND_COVERAGE.map((c) => {
                          const cell = rows.filter((r) => r.trend.momentum === m && r.coverage === c);
                          const hot = m === 'RISING' && c === 'GAP';
                          const active = momF === m && covF === c;
                          return (
                            <button
                              key={c}
                              type="button"
                              onClick={() => pickCell(m, c)}
                              aria-pressed={active}
                              title={t('trends.cell_filter')}
                              className={cx(
                                'min-h-[4.5rem] min-w-0 cursor-pointer rounded-lg border p-2 text-left transition-colors duration-180',
                                active ? 'border-lime-400 bg-lime-400/10' : hot && cell.length ? 'border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/15' : 'border-line-soft bg-panel-2 hover:border-line-strong hover:bg-steel',
                              )}
                            >
                              <span className="flex items-center justify-between gap-1">
                                <span className="font-display text-lg font-semibold text-ink tabular-nums">{cell.length}</span>
                                {hot && <span className="truncate text-[10px] font-semibold tracking-wider text-rose-300 uppercase">{t('trends.hot_zone')}</span>}
                              </span>
                              <span className="mt-1 block truncate text-[11px] text-ink-3" title={cell.map((r) => r.trend.name).join(', ')}>
                                {cell.map((r) => r.trend.name).join(' · ') || '—'}
                              </span>
                            </button>
                          );
                        })}
                      </RadarRow>
                    );
                  })}
                </div>
              </div>
            </Card>

            <div className="flex flex-wrap items-center gap-1.5">
              <label className="relative min-w-[10rem] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('trends.search_placeholder')} aria-label={t('trends.search_placeholder')} className={cx(inputCls, 'pl-7 text-xs')} />
              </label>
              <select value={kindF} onChange={(e) => setKindF(e.target.value)} aria-label={t('trends.filter_kind')} title={t('trends.filter_kind')} className={selectCls}>
                <option value="ALL">{t('trends.all_kinds')}</option>
                {TREND_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`trends.kind_${k}`)}
                  </option>
                ))}
              </select>
              <select value={momF} onChange={(e) => setMomF(e.target.value)} aria-label={t('trends.filter_momentum')} title={t('trends.filter_momentum')} className={selectCls}>
                <option value="ALL">{t('trends.all_momentum')}</option>
                {MOMENTUM.map((m) => (
                  <option key={m} value={m}>
                    {t(`trends.mom_${m}`)}
                  </option>
                ))}
              </select>
              <select value={prioF} onChange={(e) => setPrioF(e.target.value)} aria-label={t('trends.filter_priority')} title={t('trends.filter_priority')} className={selectCls}>
                <option value="ALL">{t('trends.all_priority')}</option>
                {TREND_PRIORITY.map((p) => (
                  <option key={p} value={p}>
                    {t(`trends.prio_${p}`)}
                  </option>
                ))}
              </select>
              <select value={covF} onChange={(e) => setCovF(e.target.value)} aria-label={t('trends.filter_coverage')} title={t('trends.filter_coverage')} className={selectCls}>
                <option value="ALL">{t('trends.all_coverage')}</option>
                {TREND_COVERAGE.map((c) => (
                  <option key={c} value={c}>
                    {t(`trends.cov_${c}`)}
                  </option>
                ))}
              </select>
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label={t('trends.sort')} title={t('trends.sort')} className={selectCls}>
                {SORTS.map((s) => (
                  <option key={s} value={s}>
                    {t(`trends.sort_${s}`)}
                  </option>
                ))}
              </select>
              {filtered && (
                <button type="button" onClick={resetFilters} className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-xs text-ink-3 transition-colors duration-180 hover:bg-steel hover:text-ink">
                  <X className="size-3.5" aria-hidden="true" /> {t('trends.reset_filters')}
                </button>
              )}
            </div>
            <p className="-mt-3 text-[11px] text-ink-4">{t('trends.showing', { n: shown.length, total: rows.length })}</p>

            {shown.length ? (
              <div className="grid gap-4 xl:grid-cols-2">
                {shown.map((r) => (
                  <TrendCard key={r.trend.id} row={r} navigate={navigate} monthLabel={monthLabel} fmtDate={fmtDate} onEdit={() => setEdit(r.trend)} onRemove={() => remove(r.trend)} />
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-line-strong py-10 text-center text-xs text-ink-4">{t('trends.filter_empty')}</p>
            )}
          </>
        )}
      </div>

      {edit && <TrendDialog entry={edit} categories={categories} onClose={() => setEdit(null)} />}
      {importPlan && (
        <Dialog
          open
          size="sm"
          title={t('trends.import_title')}
          onClose={() => setImportPlan(null)}
          footer={
            <>
              <Button size="sm" variant="ghost" onClick={() => setImportPlan(null)}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" variant="accent" onClick={confirmImport}>
                <FileUp className="size-3.5" aria-hidden="true" /> {t('trends.import_confirm')}
              </Button>
            </>
          }
        >
          <p className="font-mono text-xs break-all text-ink-3">{importPlan.fileName}</p>
          <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
            <li>{t('trends.import_summary', { added: importPlan.added, updated: importPlan.updated })}</li>
            {importPlan.invalid > 0 && <li className="text-amber-300">{t('trends.import_invalid', { n: importPlan.invalid })}</li>}
          </ul>
          <p className="mt-3 text-xs text-ink-4">{t('trends.import_merge_note')}</p>
        </Dialog>
      )}
    </div>
  );
}

/** Baris grid radar (fragment agar sel tetap anak langsung grid). */
function RadarRow({ children }) {
  return <>{children}</>;
}

function FontLinks({ label, items, navigate, tone }) {
  const { t } = useI18n();
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[11px] font-semibold tracking-wider text-ink-4 uppercase">
        {label} <span className="font-mono tabular-nums">{items.length}</span>
      </p>
      {items.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {items.slice(0, 6).map((m) => (
            <li key={m.font.id} className="min-w-0">
              <button
                type="button"
                onClick={() => navigate('catalog', m.font.id)}
                title={m.hits.length ? t('trends.match_hits', { list: m.hits.join(', ') }) : t('trends.match_category')}
                className={cx('max-w-[14rem] cursor-pointer truncate rounded-md px-1.5 py-0.5 text-[11px] ring-1 ring-inset transition-colors duration-180 hover:bg-steel-2', tone)}
              >
                <span className="font-mono">{m.font.tracking_code}</span> {m.font.name}
              </button>
            </li>
          ))}
          {items.length > 6 && <li className="px-1 text-[11px] text-ink-4">+{items.length - 6}</li>}
        </ul>
      ) : (
        <p className="text-[11px] text-ink-4">—</p>
      )}
    </div>
  );
}

function TrendCard({ row, navigate, monthLabel, fmtDate, onEdit, onRemove }) {
  const { t } = useI18n();
  const { trend, catalog, pipeline, coverage, opportunity } = row;
  const { cls: momCls } = MOMENTUM_META[trend.momentum];
  return (
    <article className="metal-panel flex min-w-0 flex-col rounded-xl border border-line bg-panel p-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-display text-base font-semibold text-ink" title={trend.name}>
            {trend.name}
          </h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-3">
            <span>{t(`trends.kind_${trend.kind}`)}</span>
            <span className={PRIORITY_META[trend.priority]}>{t('trends.priority_label', { p: t(`trends.prio_${trend.priority}`) })}</span>
            {trend.peak_month && <span>{t('trends.peak_label', { month: monthLabel(trend.peak_month) })}</span>}
          </p>
        </div>
        <div className="flex shrink-0 items-center">
          <button type="button" onClick={onEdit} title={t('common.edit')} aria-label={t('common.edit')} className={cx(iconBtn, 'hover:bg-steel hover:text-ink')}>
            <Pencil className="size-3.5" aria-hidden="true" />
          </button>
          <button type="button" onClick={onRemove} title={t('common.delete')} aria-label={t('common.delete')} className={cx(iconBtn, 'hover:bg-rose-500/15 hover:text-rose-300')}>
            <Trash2 className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <select
          value={trend.momentum}
          onChange={(e) => patchTrend(trend.id, { momentum: e.target.value })}
          aria-label={t('trends.momentum')}
          title={t('trends.momentum')}
          className={cx('h-6 cursor-pointer rounded-full px-1.5 text-[11px] font-medium ring-1 ring-inset transition-colors duration-180 focus:outline-none', momCls)}
        >
          {MOMENTUM.map((m) => (
            <option key={m} value={m}>
              {t(`trends.mom_${m}`)}
            </option>
          ))}
        </select>
        <span className={cx(pill, COVERAGE_META[coverage])}>{t(`trends.cov_${coverage}`)}</span>
        {trend.categories.map((c) => (
          <span key={c} className={cx(pill, 'bg-panel-2 text-ink-3 ring-line')}>
            <Layers className="size-3" aria-hidden="true" />
            {categoryLabel(c, t)}
          </span>
        ))}
      </div>

      <div className="mt-3">
        <div className="mb-1 flex items-center justify-between text-[11px] text-ink-3">
          <span title={t('trends.opportunity_hint')}>{t('trends.opportunity')}</span>
          <span className="font-mono text-ink tabular-nums">{opportunity}</span>
        </div>
        <ProgressBar pct={opportunity} tone={opportunity >= 60 ? 'lime' : opportunity >= 30 ? 'amber' : 'steel'} label={t('trends.opportunity')} />
      </div>

      {trend.keywords.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1">
          {trend.keywords.map((k) => (
            <li key={k} className="rounded bg-forge px-1.5 py-0.5 font-mono text-[10.5px] text-ink-3 ring-1 ring-line-soft">
              #{k}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 grid gap-3 border-t border-line-soft pt-3 sm:grid-cols-2">
        <FontLinks label={t('trends.in_catalog')} items={catalog} navigate={navigate} tone="bg-emerald-500/10 text-emerald-200 ring-emerald-500/25" />
        <FontLinks label={t('trends.in_pipeline')} items={pipeline} navigate={navigate} tone="bg-violet-500/10 text-violet-200 ring-violet-500/25" />
      </div>
      <p className={cx('mt-2 text-[11px]', coverage === 'GAP' ? 'text-rose-300' : coverage === 'PIPELINE' ? 'text-violet-300' : 'text-ink-4')}>{t(`trends.advice_${coverage}`)}</p>

      {trend.note && <p className="mt-3 line-clamp-3 text-xs whitespace-pre-line text-ink-2">{trend.note}</p>}
      {trend.refs.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {trend.refs.map((u) => (
            <li key={u} className="min-w-0">
              <a href={u} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full cursor-pointer items-center gap-1 truncate text-[11px] text-sky-300 transition-colors duration-180 hover:text-sky-200">
                <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{u.replace(/^https?:\/\//, '')}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-auto pt-3 text-[10.5px] text-ink-4">{t('trends.updated', { date: fmtDate(trend.updated_at) })}</p>
    </article>
  );
}

function TrendDialog({ entry, categories, onClose }) {
  const { t } = useI18n();
  const toast = useToast();
  const isNew = !entry.id;
  const [form, setForm] = useState({
    name: entry.name ?? '',
    kind: entry.kind ?? 'STYLE',
    momentum: entry.momentum ?? 'RISING',
    priority: entry.priority ?? 'MEDIUM',
    peak_month: entry.peak_month ?? '',
    categories: entry.categories ?? [],
    keywords: (entry.keywords ?? []).join(', '),
    refs: (entry.refs ?? []).join('\n'),
    note: entry.note ?? '',
  });
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleCat = (c) => setForm((f) => ({ ...f, categories: f.categories.includes(c) ? f.categories.filter((x) => x !== c) : [...f.categories, c] }));

  function submit(e) {
    e?.preventDefault();
    if (!form.name.trim()) {
      setError(t('trends.err_TREND_INVALID'));
      return;
    }
    try {
      saveTrend({
        ...entry,
        ...form,
        peak_month: form.peak_month || null,
        keywords: form.keywords.split(/[,;\n]/),
        refs: form.refs.split(/\s*\n\s*/),
      });
      toast(t(isNew ? 'trends.created' : 'trends.saved'), 'success');
      onClose();
    } catch (err) {
      setError(t(`trends.err_${err.code ?? 'TREND_INVALID'}`));
    }
  }

  return (
    <Dialog
      open
      size="md"
      title={t(isNew ? 'trends.add' : 'trends.edit')}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" variant="accent" onClick={submit}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3">
        <Field label={t('trends.field_name')} error={error}>
          <input value={form.name} onChange={set('name')} maxLength={80} placeholder={t('trends.field_name_placeholder')} className={inputCls} autoFocus />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('trends.field_kind')}>
            <select value={form.kind} onChange={set('kind')} className={cx(inputCls, 'cursor-pointer')}>
              {TREND_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`trends.kind_${k}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('trends.momentum')}>
            <select value={form.momentum} onChange={set('momentum')} className={cx(inputCls, 'cursor-pointer')}>
              {MOMENTUM.map((m) => (
                <option key={m} value={m}>
                  {t(`trends.mom_${m}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('trends.field_priority')}>
            <select value={form.priority} onChange={set('priority')} className={cx(inputCls, 'cursor-pointer')}>
              {TREND_PRIORITY.map((p) => (
                <option key={p} value={p}>
                  {t(`trends.prio_${p}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('trends.field_peak')} hint={t('trends.field_peak_hint')}>
            <input type="month" value={form.peak_month} onChange={set('peak_month')} className={cx(inputCls, 'cursor-pointer')} />
          </Field>
        </div>
        <Field label={t('trends.field_keywords')} hint={t('trends.field_keywords_hint')}>
          <input value={form.keywords} onChange={set('keywords')} placeholder={t('trends.field_keywords_placeholder')} className={inputCls} />
        </Field>
        <div className="text-xs">
          <span className="font-medium text-ink-2">{t('trends.field_categories')}</span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {categories.map((c) => {
              const on = form.categories.includes(c);
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleCat(c)}
                  aria-pressed={on}
                  className={cx(
                    'cursor-pointer rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset transition-colors duration-180',
                    on ? 'bg-lime-400/15 text-lime-200 ring-lime-400/40' : 'bg-steel text-ink-3 ring-line-strong hover:text-ink',
                  )}
                >
                  {categoryLabel(c, t)}
                </button>
              );
            })}
          </div>
          <span className="mt-1 block text-[11px] text-ink-4">{t('trends.field_categories_hint')}</span>
        </div>
        <Field label={t('trends.field_refs')} hint={t('trends.field_refs_hint')}>
          <textarea value={form.refs} onChange={set('refs')} rows={2} placeholder="https://…" className="w-full resize-y rounded-md border border-line-strong bg-field px-2 py-1.5 font-mono text-xs focus:border-line-bright focus:outline-none" />
        </Field>
        <Field label={t('trends.field_note')}>
          <textarea value={form.note} onChange={set('note')} rows={3} maxLength={1000} placeholder={t('trends.field_note_placeholder')} className="w-full resize-y rounded-md border border-line-strong bg-field px-2 py-1.5 text-sm focus:border-line-bright focus:outline-none" />
        </Field>
      </form>
    </Dialog>
  );
}
