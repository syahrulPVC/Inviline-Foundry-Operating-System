import { useState } from 'react';
import { useI18n } from '../../i18n/index.jsx';
import { suggestGlyphs, tipCode } from '../../services/glyphGuide.js';
import { labelOf } from '../../services/sketchDefs.js';
import { BADGE, Button, cx } from '../ui.jsx';

const FIRST = 12;
/** Garis bantu dalam em dari atas kotak; mengikuti metrik Inter dengan line-height 1.6. */
const LINES = [['cap', 0.436], ['xheight', 0.618], ['baseline', 1.164]];

/** Saran bentuk glyph yang masih kurang, per set. */
export default function GlyphSuggestions({ report }) {
  const { t } = useI18n();
  const sets = suggestGlyphs(report);
  if (!sets.length) return null;
  return (
    <section aria-label={t('submissions.suggest_title')} className="space-y-4 rounded-lg bg-field px-3 py-3 ring-1 ring-line">
      <div className="space-y-1 text-[13px]">
        <h4 className="font-semibold text-ink">{t('submissions.suggest_title')}</h4>
        <p className="text-ink-3">{t('submissions.suggest_note')}</p>
        {report.unnamed > 0 && <p className="text-ink-2">{t('submissions.suggest_unnamed', { count: report.unnamed })}</p>}
      </div>
      {sets.map((s) => <SuggestedSet key={s.id} set={s} tier={report.blocked?.tier} />)}
    </section>
  );
}

function SuggestedSet({ set, tier }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const shown = all ? set.glyphs : set.glyphs.slice(0, FIRST);
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink">
        {labelOf(set.id)}
        <span className="font-normal text-ink-3">{t('submissions.suggest_need', { count: set.need })}</span>
        {set.blocking && <span className={cx('rounded px-1.5 py-0.5 text-[11px]', BADGE.frame)}>{t('submissions.suggest_blocking', { tier: t(`guidelines.tier_${tier}`) })}</span>}
      </p>
      {set.example && (
        <p className="text-[13px] text-ink-2">
          {t(`submissions.sethint_${set.id}`)} {t('submissions.suggest_name')} <code className="font-mono text-ink">{set.example}</code>
        </p>
      )}
      {shown.length > 0 && (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((g) => <GlyphCard key={g.ch} glyph={g} />)}
        </ul>
      )}
      {set.glyphs.length > FIRST && (
        <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? t('submissions.suggest_less') : t('submissions.suggest_all', { count: set.glyphs.length })}
        </Button>
      )}
    </div>
  );
}

function GlyphCard({ glyph: g }) {
  const { t } = useI18n();
  const tip = {
    mark: () => t('submissions.tip_mark', { base: g.base, mark: t(`glyphtip.mark_${g.mark}`) }),
    shape: () => t(`glyphtip.${tipCode(g.ch)}`),
    liga: () => t('submissions.tip_liga', { letters: [...g.ch].join(' + ') }),
    plain: () => t('submissions.tip_plain'),
  }[g.kind]();
  return (
    <li className="flex gap-3 rounded-lg bg-panel p-2 ring-1 ring-line">
      <div aria-hidden="true" className="relative h-[1.6em] w-[1.6em] shrink-0 overflow-hidden rounded bg-forge text-center font-sans text-[52px] leading-[1.6] font-medium text-ink ring-1 ring-line">
        {LINES.map(([id, top]) => <span key={id} className={cx('absolute inset-x-0 border-t', id === 'baseline' ? 'border-white/45' : 'border-dashed border-white/20')} style={{ top: `${top}em` }} />)}
        {/* Huruf dasar redup di atas glyph utuh, jadi yang terang hanya bagian yang perlu ditambahkan. */}
        <span className="relative inline-block whitespace-nowrap">
          {g.ch}
          {g.base && <span className="absolute top-0 left-0 text-steel-4">{g.base}</span>}
        </span>
      </div>
      <div className="min-w-0 flex-1 text-[12.5px] leading-5">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold text-ink">{g.ch}</span>
          <code className="font-mono text-[11px] break-all text-ink-3">{g.name}</code>
        </p>
        <p className="text-ink-2">{tip}</p>
      </div>
    </li>
  );
}
