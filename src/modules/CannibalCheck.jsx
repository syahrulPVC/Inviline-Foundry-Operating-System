import { useEffect, useMemo, useState } from 'react';
import { GitCompareArrows, Search, Lightbulb, FlaskConical, Target, ChevronDown, ArrowLeftRight, X, LibraryBig } from 'lucide-react';
import { useEntity, usePrefValue } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { PageHeader, Card, Empty, Stat, StageBadge, Button, cx } from '../components/ui.jsx';
import { inputCls } from '../components/Dialog.jsx';
import { ProgressBar } from '../components/release/shared.jsx';
import { listCategories, categoryLabel } from '../data/categories.js';
import { RISK_LEVELS, LIFECYCLES, REVIEW_STATUS, findOverlaps, checkConcept, readReviews, reviewOf, setReview } from '../services/cannibalService.js';

export const RISK_META = {
  HIGH: 'bg-rose-500/10 text-rose-200 ring-rose-500/30',
  MEDIUM: 'bg-amber-500/10 text-amber-200 ring-amber-500/30',
  LOW: 'bg-sky-500/10 text-sky-200 ring-sky-500/30',
};
const RISK_BAR = { HIGH: 'bg-rose-400', MEDIUM: 'bg-amber-400', LOW: 'bg-sky-400' };
const REVIEW_META = {
  OPEN: 'bg-steel text-ink-2 ring-line-strong',
  WATCH: 'bg-amber-500/10 text-amber-200 ring-amber-500/30',
  INTENTIONAL: 'bg-violet-500/10 text-violet-200 ring-violet-500/30',
  RESOLVED: 'bg-emerald-500/10 text-emerald-200 ring-emerald-500/30',
};
const PAGE = 30;

const pill = 'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset';
const selectCls =
  'h-8 min-w-0 max-w-[12rem] cursor-pointer rounded-md border border-line-strong bg-field px-2 text-xs text-ink transition-colors duration-180 hover:border-line-bright focus:border-line-bright focus:outline-none';

export function ScoreMeter({ score, risk, label }) {
  return (
    <div role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score} aria-label={label} className="h-1.5 w-full overflow-hidden rounded-full bg-forge ring-1 ring-line-soft">
      <div className={cx('h-full rounded-full transition-[width] duration-180 ease-out', RISK_BAR[risk])} style={{ width: `${Math.max(2, Math.min(100, score))}%` }} />
    </div>
  );
}

export default function CannibalCheck({ fontId, navigate }) {
  const { t } = useI18n();
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const kits = useEntity('marketing_kits');
  const reviews = usePrefValue(readReviews);
  const pairs = useMemo(() => findOverlaps(fonts, { releases, kits }), [fonts, releases, kits]);
  const categories = useMemo(() => listCategories(fonts), [fonts]);

  const [q, setQ] = useState('');
  const [riskF, setRiskF] = useState('ALL');
  const [lifeF, setLifeF] = useState('ALL');
  const [reviewF, setReviewF] = useState('ALL');
  const [catF, setCatF] = useState('ALL');
  const [fontF, setFontF] = useState(fontId && fonts.some((f) => f.id === fontId) ? fontId : 'ALL');
  const [limit, setLimit] = useState(PAGE);
  // Lompat cepat dari modul lain (#/cannibal/<fontId>) saat modul sudah terbuka → ikuti font baru.
  useEffect(() => {
    if (fontId && fonts.some((f) => f.id === fontId)) setFontF(fontId);
  }, [fontId]);

  const term = q.trim().toLowerCase();
  const matchFont = (f) => [f.name, f.tracking_code, f.category, ...(f.mood_tags ?? [])].some((s) => String(s ?? '').toLowerCase().includes(term));
  const shown = pairs.filter((p) => {
    const rv = reviewOf(reviews, p.key).status;
    return (
      (riskF === 'ALL' || p.risk === riskF) &&
      (lifeF === 'ALL' || p.lifecycle === lifeF) &&
      (reviewF === 'ALL' || rv === reviewF) &&
      (catF === 'ALL' || p.a.category === catF || p.b.category === catF) &&
      (fontF === 'ALL' || p.a.id === fontF || p.b.id === fontF) &&
      (!term || matchFont(p.a) || matchFont(p.b) || p.reasons.some((r) => String(r.params?.list ?? '').includes(term)))
    );
  });
  const filtered = riskF !== 'ALL' || lifeF !== 'ALL' || reviewF !== 'ALL' || catF !== 'ALL' || fontF !== 'ALL' || !!term;
  const resetFilters = () => {
    setQ('');
    setRiskF('ALL');
    setLifeF('ALL');
    setReviewF('ALL');
    setCatF('ALL');
    setFontF('ALL');
  };

  const open = pairs.filter((p) => p.risk !== 'LOW' && ['OPEN', 'WATCH'].includes(reviewOf(reviews, p.key).status));
  const involved = new Set(pairs.filter((p) => p.risk !== 'LOW').flatMap((p) => [p.a.id, p.b.id]));

  // Font dengan tumpang tindih terbanyak/terberat.
  const hotspots = useMemo(() => {
    const m = new Map();
    for (const p of pairs) {
      for (const f of [p.a, p.b]) {
        const cur = m.get(f.id) ?? { font: f, max: 0, count: 0 };
        cur.max = Math.max(cur.max, p.score);
        if (p.risk !== 'LOW') cur.count += 1;
        m.set(f.id, cur);
      }
    }
    return [...m.values()].sort((a, b) => b.max - a.max || b.count - a.count).slice(0, 6);
  }, [pairs]);

  return (
    <div>
      <PageHeader index={12} title={t('sidebar.item_cannibal')} subtitle={t('cannibal.subtitle')} />
      <div className="space-y-6 p-8">
        {fonts.length < 2 ? (
          <Empty
            icon={GitCompareArrows}
            title={t('cannibal.need_two')}
            action={
              <Button size="sm" onClick={() => navigate('catalog')}>
                <LibraryBig className="size-3.5" aria-hidden="true" /> {t('empty.open_catalog')}
              </Button>
            }
          >
            {t('cannibal.need_two_hint')}
          </Empty>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              <Stat label={t('cannibal.stat_pairs')} value={pairs.length} hint={t('cannibal.stat_pairs_hint', { n: fonts.length })} />
              <Stat label={t('cannibal.stat_high')} value={pairs.filter((p) => p.risk === 'HIGH').length} tone="rose" hint={t('cannibal.stat_high_hint')} />
              <Stat label={t('cannibal.stat_medium')} value={pairs.filter((p) => p.risk === 'MEDIUM').length} tone="amber" hint={t('cannibal.stat_medium_hint', { n: involved.size })} />
              <Stat label={t('cannibal.stat_open')} value={open.length} tone="sky" hint={t('cannibal.stat_open_hint')} />
            </div>

            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
              <Card title={t('cannibal.pairs_title')} icon={GitCompareArrows} bodyClassName="p-0">
                <div className="flex flex-wrap items-center gap-1.5 border-b border-line-soft px-4 py-2.5">
                  <label className="relative min-w-[10rem] flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('cannibal.search_placeholder')} aria-label={t('cannibal.search_placeholder')} className={cx(inputCls, 'pl-7 text-xs')} />
                  </label>
                  <select value={riskF} onChange={(e) => setRiskF(e.target.value)} aria-label={t('cannibal.filter_risk')} title={t('cannibal.filter_risk')} className={selectCls}>
                    <option value="ALL">{t('cannibal.all_risk')}</option>
                    {RISK_LEVELS.map((r) => (
                      <option key={r} value={r}>
                        {t(`cannibal.risk_${r}`)}
                      </option>
                    ))}
                  </select>
                  <select value={lifeF} onChange={(e) => setLifeF(e.target.value)} aria-label={t('cannibal.filter_life')} title={t('cannibal.filter_life')} className={selectCls}>
                    <option value="ALL">{t('cannibal.all_life')}</option>
                    {LIFECYCLES.map((l) => (
                      <option key={l} value={l}>
                        {t(`cannibal.life_${l}`)}
                      </option>
                    ))}
                  </select>
                  <select value={reviewF} onChange={(e) => setReviewF(e.target.value)} aria-label={t('cannibal.filter_review')} title={t('cannibal.filter_review')} className={selectCls}>
                    <option value="ALL">{t('cannibal.all_review')}</option>
                    {REVIEW_STATUS.map((s) => (
                      <option key={s} value={s}>
                        {t(`cannibal.review_${s}`)}
                      </option>
                    ))}
                  </select>
                  <select value={catF} onChange={(e) => setCatF(e.target.value)} aria-label={t('cannibal.filter_category')} title={t('cannibal.filter_category')} className={selectCls}>
                    <option value="ALL">{t('cannibal.all_categories')}</option>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {categoryLabel(c, t)}
                      </option>
                    ))}
                  </select>
                  <select value={fontF} onChange={(e) => setFontF(e.target.value)} aria-label={t('cannibal.filter_font')} title={t('cannibal.filter_font')} className={selectCls}>
                    <option value="ALL">{t('cannibal.all_fonts')}</option>
                    {[...fonts]
                      .sort((a, b) => a.tracking_code.localeCompare(b.tracking_code))
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.tracking_code} · {f.name}
                        </option>
                      ))}
                  </select>
                  {filtered && (
                    <button type="button" onClick={resetFilters} className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-xs text-ink-3 transition-colors duration-180 hover:bg-steel hover:text-ink">
                      <X className="size-3.5" aria-hidden="true" /> {t('cannibal.reset_filters')}
                    </button>
                  )}
                </div>
                <p className="border-b border-line-soft px-4 py-2 text-[11px] text-ink-4">{t('cannibal.showing', { n: shown.length, total: pairs.length })}</p>
                {shown.length ? (
                  <ul className="divide-y divide-line-soft">
                    {shown.slice(0, limit).map((p) => (
                      <PairRow key={p.key} pair={p} review={reviewOf(reviews, p.key)} navigate={navigate} />
                    ))}
                  </ul>
                ) : (
                  <p className="px-4 py-10 text-center text-xs text-ink-4">{pairs.length ? t('cannibal.filter_empty') : t('cannibal.no_pairs')}</p>
                )}
                {shown.length > limit && (
                  <div className="border-t border-line-soft p-3 text-center">
                    <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium text-ink-2 transition-colors duration-180 hover:bg-steel hover:text-ink">
                      {t('cannibal.show_more', { n: shown.length - limit })}
                    </button>
                  </div>
                )}
              </Card>

              <div className="min-w-0 space-y-6">
                <ConceptChecker fonts={fonts} releases={releases} kits={kits} categories={categories} navigate={navigate} />
                <Card title={t('cannibal.hotspots_title')} icon={Target}>
                  {hotspots.length ? (
                    <ul className="space-y-2.5">
                      {hotspots.map((h) => (
                        <li key={h.font.id}>
                          <button
                            type="button"
                            onClick={() => setFontF(h.font.id)}
                            title={t('cannibal.hotspot_filter')}
                            className={cx('w-full cursor-pointer rounded-md p-1.5 text-left transition-colors duration-180 hover:bg-steel', fontF === h.font.id && 'bg-steel')}
                          >
                            <span className="mb-1 flex items-center justify-between gap-2 text-xs">
                              <span className="min-w-0 truncate text-ink-2">
                                <span className="font-mono text-[11px] text-lime-400">{h.font.tracking_code}</span> {h.font.name}
                              </span>
                              <span className="shrink-0 font-mono text-[11px] text-ink-3 tabular-nums">{t('cannibal.hotspot_meta', { score: h.max, n: h.count })}</span>
                            </span>
                            <ProgressBar pct={h.max} tone={h.max >= 60 ? 'amber' : 'lime'} label={h.font.name} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-ink-4">{t('cannibal.no_pairs')}</p>
                  )}
                  <p className="mt-3 text-[11px] text-ink-4">{t('cannibal.method_note')}</p>
                </Card>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function FontChip({ font, navigate }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => navigate('catalog', font.id)}
      title={t('cannibal.open_font')}
      className="group min-w-0 flex-1 cursor-pointer rounded-md px-2 py-1 text-left transition-colors duration-180 hover:bg-steel"
    >
      <span className="block truncate text-sm text-ink">
        <span className="font-mono text-[11px] text-lime-400">{font.tracking_code}</span> {font.name}
      </span>
      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3">
        <span className="truncate">{categoryLabel(font.category, t)}</span>
        <StageBadge status={font.stage_status} />
      </span>
    </button>
  );
}

function ReasonChips({ reasons }) {
  const { t } = useI18n();
  return (
    <ul className="flex flex-wrap gap-1.5">
      {reasons.map((r) => (
        <li key={r.code} className="max-w-full truncate rounded-md bg-steel px-1.5 py-0.5 text-[11px] text-ink-2 ring-1 ring-line-strong ring-inset" title={t(`cannibal.reason_${r.code}`, r.params)}>
          {t(`cannibal.reason_${r.code}`, r.params)}
        </li>
      ))}
    </ul>
  );
}

function PairRow({ pair, review, navigate }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(review.note);
  const params = {
    a: pair.a.name,
    b: pair.b.name,
    uniqueA: pair.uniqueA.slice(0, 4).join(', ') || '—',
    uniqueB: pair.uniqueB.slice(0, 4).join(', ') || '—',
  };
  return (
    <li className="px-4 py-3 transition-colors duration-180 hover:bg-panel-2/60">
      <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <FontChip font={pair.a} navigate={navigate} />
          <ArrowLeftRight className="size-4 shrink-0 text-ink-4" aria-hidden="true" />
          <FontChip font={pair.b} navigate={navigate} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="font-display text-xl font-semibold text-ink tabular-nums" title={t('cannibal.score')}>
            {pair.score}
          </span>
          <span className={cx(pill, RISK_META[pair.risk])}>{t(`cannibal.risk_${pair.risk}`)}</span>
        </div>
      </div>
      <div className="mt-2">
        <ScoreMeter score={pair.score} risk={pair.risk} label={t('cannibal.score')} />
      </div>
      <div className="mt-2.5">
        <ReasonChips reasons={pair.reasons} />
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <span className={cx(pill, 'bg-panel-2 text-ink-3 ring-line')}>{t(`cannibal.life_${pair.lifecycle}`)}</span>
        <select
          value={review.status}
          onChange={(e) => setReview(pair.key, e.target.value, note)}
          aria-label={t('cannibal.review')}
          title={t('cannibal.review')}
          className={cx('h-6 cursor-pointer rounded-full px-1.5 text-[11px] font-medium ring-1 ring-inset transition-colors duration-180 focus:outline-none', REVIEW_META[review.status])}
        >
          {REVIEW_STATUS.map((s) => (
            <option key={s} value={s}>
              {t(`cannibal.review_${s}`)}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-ink-2 transition-colors duration-180 hover:bg-steel hover:text-ink"
        >
          <Lightbulb className="size-3.5 text-lime-400" aria-hidden="true" />
          {t('cannibal.suggestions', { n: pair.suggestions.length })}
          <ChevronDown className={cx('size-3.5 transition-transform duration-180', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div className="mt-2.5 space-y-2.5 rounded-lg border border-line-soft bg-forge/60 p-3">
          <ul className="space-y-1.5 text-xs text-ink-2">
            {pair.suggestions.map((s) => (
              <li key={s} className="flex gap-2">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-lime-400" aria-hidden="true" />
                <span>{t(`cannibal.sug_${s}`, params)}</span>
              </li>
            ))}
          </ul>
          <label className="block text-[11px] text-ink-3">
            {t('cannibal.review_note')}
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => note !== review.note && setReview(pair.key, review.status, note)}
              placeholder={t('cannibal.review_note_placeholder')}
              maxLength={500}
              className={cx(inputCls, 'mt-1 text-xs')}
            />
          </label>
        </div>
      )}
    </li>
  );
}

function ConceptChecker({ fonts, releases, kits, categories, navigate }) {
  const { t } = useI18n();
  const [category, setCategory] = useState('');
  const [tags, setTags] = useState('');
  const [desc, setDesc] = useState('');
  const hasInput = category || tags.trim() || desc.trim();
  const results = useMemo(
    () => (hasInput ? checkConcept({ category, tags: tags.split(/[,;\n]/), description: desc }, fonts, { releases, kits }).slice(0, 5) : []),
    [hasInput, category, tags, desc, fonts, releases, kits],
  );
  return (
    <Card title={t('cannibal.concept_title')} icon={FlaskConical}>
      <p className="mb-3 text-xs text-ink-3">{t('cannibal.concept_hint')}</p>
      <div className="space-y-2">
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t('cannibal.concept_category')} className={cx(selectCls, 'w-full max-w-none')}>
          <option value="">{t('cannibal.concept_category')}</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {categoryLabel(c, t)}
            </option>
          ))}
        </select>
        <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t('cannibal.concept_tags')} aria-label={t('cannibal.concept_tags')} className={cx(inputCls, 'text-xs')} />
        <textarea
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          rows={2}
          placeholder={t('cannibal.concept_desc')}
          aria-label={t('cannibal.concept_desc')}
          className="w-full resize-y rounded-md border border-line-strong bg-field px-2 py-1.5 text-xs focus:border-line-bright focus:outline-none"
        />
      </div>
      {hasInput && (
        <div className="mt-3 border-t border-line-soft pt-3" aria-live="polite">
          {results.length ? (
            <ul className="space-y-3">
              {results.map((r) => (
                <li key={r.font.id} className="min-w-0">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => navigate('catalog', r.font.id)}
                      className="min-w-0 cursor-pointer truncate rounded text-left text-xs text-ink-2 transition-colors duration-180 hover:text-ink"
                      title={t('cannibal.open_font')}
                    >
                      <span className="font-mono text-[11px] text-lime-400">{r.font.tracking_code}</span> {r.font.name}
                    </button>
                    <span className={cx(pill, 'shrink-0', RISK_META[r.risk])}>
                      {r.score} · {t(`cannibal.risk_${r.risk}`)}
                    </span>
                  </div>
                  <ScoreMeter score={r.score} risk={r.risk} label={r.font.name} />
                  <div className="mt-1.5">
                    <ReasonChips reasons={r.reasons} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-emerald-300">{t('cannibal.concept_clear')}</p>
          )}
        </div>
      )}
    </Card>
  );
}
