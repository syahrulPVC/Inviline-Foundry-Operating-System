import { useState } from 'react';
import { useI18n } from '../../i18n/index.jsx';
import { extraMissing, reportSets, tipCode } from '../../services/glyphGuide.js';
import { labelOf } from '../../services/sketchDefs.js';
import { BADGE, Button, cx } from '../ui.jsx';

const FIRST = 6;
/** Sisa kartu sesedikit ini langsung ditampilkan, tanpa tombol. */
const SPARE = 2;
/** Cukup untuk ASCII core & Latin-1 (62 karakter). */
const MAX_CHARS = 64;
const SET_CLS = { OK: 'text-ink-2', PARTIAL: 'text-ink underline decoration-dashed underline-offset-4', MISSING: 'font-bold text-ink underline underline-offset-4', MANUAL: 'text-ink-3' };
/** Garis bantu dalam em dari atas kotak; mengikuti metrik Inter dengan line-height 1.6. */
const LINES = [['cap', 0.436], ['xheight', 0.618], ['baseline', 1.164]];

/** Set wajib: status, karakter yang kurang, dan acuan bentuk untuk glyph yang tidak lazim. */
export default function RequiredSets({ report }) {
  const { t } = useI18n();
  const sets = reportSets(report);
  const extra = extraMissing(report);
  const noted = sets.find((s) => s.guide.length > 0)?.id;
  return (
    <section aria-label={t('submissions.sets_title')} className="rounded-lg bg-field px-3 py-3 text-[13px] ring-1 ring-line">
      <h4 className="font-semibold text-ink">{t('submissions.sets_title')}</h4>
      {report.unnamed > 0 && report.recognized > 0 && <p className="mt-1 text-ink-2">{t('submissions.sheet_unnamed', { count: report.unnamed })}</p>}
      <ul className="mt-1 divide-y divide-line-soft">
        {sets.map((s) => <SetRow key={s.id} set={s} tier={report.blocked?.tier} note={s.id === noted} />)}
        {extra.length > 0 && (
          <li className="space-y-1.5 py-3 last:pb-0">
            <p className="text-ink-2">{t('submissions.sheet_missing')}</p>
            <Chars chars={extra} />
          </li>
        )}
      </ul>
    </section>
  );
}

function Chars({ chars }) {
  return (
    <p className="flex flex-wrap gap-1">
      {chars.map((c) => <span key={c} className="min-w-6 rounded border border-line-strong bg-panel px-1.5 text-center font-mono text-[13px] leading-6 text-ink">{c}</span>)}
    </p>
  );
}

function SetRow({ set, tier, note }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const total = set.groups.flat().length;
  const more = set.guide.length > FIRST + SPARE;
  let left = MAX_CHARS;
  const groups = set.groups.map((g) => {
    const part = g.slice(0, left);
    left -= part.length;
    return part;
  }).filter((g) => g.length);
  return (
    <li className="space-y-2 py-3 last:pb-0">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium text-ink">{labelOf(set.id)}</span>
        <span className={SET_CLS[set.status]}>{t(`submissions.set_${set.status}`)}</span>
        {set.total > 0 && <span className="font-mono text-[11px] text-ink-3 tabular-nums">{set.found}/{set.total}</span>}
        {total > 0 && <span className="text-ink-3">{t('submissions.suggest_need', { count: total })}</span>}
        {set.blocking && <span className={cx('rounded px-1.5 py-0.5 text-[11px]', BADGE.frame)}>{t('submissions.suggest_blocking', { tier: t(`guidelines.tier_${tier}`) })}</span>}
      </p>
      {total > 0 && (
        <div className="space-y-1.5">
          {groups.map((g) => <Chars key={g[0]} chars={g} />)}
          {total > MAX_CHARS && <p className="font-mono text-xs text-ink-3">+{total - MAX_CHARS}</p>}
        </div>
      )}
      {set.example && (
        <p className="text-ink-2">
          {t(`submissions.sethint_${set.id}`)} {t('submissions.suggest_name')} <code className="font-mono text-ink">{set.example}</code>
        </p>
      )}
      {set.guide.length > 0 && (
        <div className="space-y-2">
          {note && <p className="text-ink-3">{t('submissions.suggest_note')}</p>}
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {(all || !more ? set.guide : set.guide.slice(0, FIRST)).map((g) => <GlyphCard key={g.ch} glyph={g} />)}
          </ul>
          {more && (
            <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll((v) => !v)}>
              {all ? t('submissions.suggest_less') : t('submissions.suggest_all', { count: set.guide.length })}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function GlyphCard({ glyph: g }) {
  const { t } = useI18n();
  const tip = {
    mark: () => t('submissions.tip_mark', { base: g.base, mark: t(`glyphtip.mark_${g.mark}`) }),
    shape: () => t(`glyphtip.${tipCode(g.ch)}`),
    liga: () => t('submissions.tip_liga', { letters: [...g.ch].join(' + ') }),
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
