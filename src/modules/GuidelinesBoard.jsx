import { useState } from 'react';
import { BookOpenCheck, Download, Eye, Pencil } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { useAccess } from '../hooks/useAuth.js';
import { listGuidelines } from '../services/submissionService.js';
import { labelOf, rulesFor } from '../services/sketchDefs.js';
import { AsyncBody } from '../components/submissions/shared.jsx';
import RuleDialog from '../components/submissions/RuleDialog.jsx';
import ReleasePolicyCard from '../components/release/ReleasePolicyCard.jsx';
import { CopyButton } from '../components/release/shared.jsx';
import { demoChars, demoLabel, readDemo, withheldLabel, withheldSets } from '../services/demoStandard.js';
import { Button, cx, Empty, PageHeader } from '../components/ui.jsx';

/** Board Guidelines — ruleset `public.font_guidelines_rules` per kategori & tier; Lead/Admin bisa mengubahnya. */
export default function GuidelinesBoard({ view }) {
  const { t } = useI18n();
  const state = useAsync(listGuidelines);
  const { canReview, isDesigner } = useAccess();
  const [picked, setPicked] = useState(null);
  const [editing, setEditing] = useState(null);
  const rules = state.data ?? [];
  const categories = [...new Set(rules.map((r) => r.category))];
  const category = picked ?? (categories.includes(view) ? view : categories[0]);

  return (
    <div>
      <PageHeader index="15" title={t('nav.guidelines')} subtitle={t('guidelines.subtitle')} />
      <div className="space-y-5 p-4 sm:p-8">
        <AsyncBody state={state} empty={<Empty icon={BookOpenCheck} title={t('guidelines.empty')} />}>
          <div role="group" aria-label={t('guidelines.category')} className="flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={c === category}
                onClick={() => setPicked(c)}
                className={cx('cursor-pointer rounded-md px-3 py-1.5 text-[13px] font-medium ring-1 transition-colors duration-180', c === category ? 'bg-steel-2 text-ink ring-line-bright' : 'bg-field text-ink-3 ring-line hover:text-ink')}
              >
                {labelOf(c)}
              </button>
            ))}
          </div>
          <p className="max-w-3xl text-[13px] text-ink-3">{t('guidelines.demo_note')}</p>
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
            {rulesFor(rules, category).map((r) => (
              <TierCard key={r.tier} rule={r} onEdit={canReview ? () => setEditing(r) : null} />
            ))}
          </div>
        </AsyncBody>
        {!isDesigner && <ReleasePolicyCard />}
        {editing && (
          <RuleDialog
            rule={editing}
            rules={rules}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              state.reload();
            }}
          />
        )}
      </div>
    </div>
  );
}

function TierCard({ rule, onEdit }) {
  const { t } = useI18n();
  const { markets = [], demo: _demo, ...spec } = rule.preview_spec ?? {};
  return (
    <section className={cx('metal-panel flex min-w-0 flex-col gap-4 rounded-xl border bg-panel p-4', rule.is_default_target ? 'border-lime-400/50' : 'border-line')}>
      <header>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-ink">{t(`guidelines.tier_${rule.tier}`)}</h2>
          <span className="flex items-center gap-1.5">
            {rule.is_default_target && <span className="rounded bg-lime-400/10 px-1.5 py-0.5 text-[11px] font-medium text-lime-300 ring-1 ring-lime-400/30">{t('guidelines.default_target')}</span>}
            {onEdit && <Button size="sm" variant="ghost" aria-label={t('guidelines.edit', { tier: t(`guidelines.tier_${rule.tier}`) })} onClick={onEdit}><Pencil className="size-3.5" aria-hidden="true" /></Button>}
          </span>
        </div>
        <p className="mt-2 text-sm text-ink-3">
          <span className="font-display text-3xl font-semibold text-ink tabular-nums">{rule.min_glyphs}</span> {t('guidelines.min_glyphs')}
        </p>
      </header>
      <SetList title={t('guidelines.required')} items={rule.required_sets} cls="bg-steel text-ink ring-line-strong" />
      <SetList title={t('guidelines.recommended')} items={rule.recommended_sets} cls="bg-field text-ink-3 ring-line" />
      <DemoStandard rule={rule} />
      <div className="mt-auto border-t border-line-soft pt-3">
        <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-ink-2">
          <Eye className="size-3.5 text-ink-4" aria-hidden="true" /> {t('guidelines.preview')}
        </h3>
        <ul className="space-y-1 text-[13px] text-ink">
          {markets.map((m) => (
            <li key={m}>{labelOf(m)}</li>
          ))}
          {Object.entries(spec).map(([k, v]) => (
            <li key={k} className="text-ink-3">{labelOf(k)}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Isi versi demo untuk jenis & tier ini: jumlah, karakter yang boleh ada, dan yang disimpan untuk versi penuh. */
function DemoStandard({ rule }) {
  const { t } = useI18n();
  const demo = readDemo(rule);
  const chars = demoChars(demo.sets);
  const withheld = withheldSets(rule, demo);
  return (
    <section aria-label={t('guidelines.demo')} className="space-y-3 rounded-lg bg-field p-3 ring-1 ring-line">
      <div>
        <h3 className="flex items-center gap-1.5 text-xs font-medium text-ink-2">
          <Download className="size-3.5 text-ink-4" aria-hidden="true" /> {t('guidelines.demo')}
        </h3>
        <p className="mt-1 text-[13px] text-ink-3">
          <span className="font-display text-xl font-semibold text-ink tabular-nums">{demo.glyphs}</span> {t('guidelines.demo_glyphs', { pct: Math.round((demo.glyphs / rule.min_glyphs) * 100) })}
        </p>
      </div>
      <SetList title={t('guidelines.demo_included')} items={demo.sets} cls="bg-steel text-ink ring-line-strong" label={demoLabel} />
      {withheld.length > 0 && <SetList title={t('guidelines.demo_withheld')} items={withheld} cls="bg-panel text-ink-3 ring-line" label={(id) => withheldLabel(id, demo)} />}
      {chars.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-ink-3 hover:text-ink">{t('guidelines.demo_chars', { count: chars.length })}</summary>
          <p className="mt-2 font-mono text-[13px] leading-6 break-all text-ink">{chars.join('')}</p>
          <CopyButton text={chars.join('')} className="-ml-1.5" />
        </details>
      )}
    </section>
  );
}

function SetList({ title, items, cls, label = labelOf }) {
  return (
    <div>
      <h3 className="mb-1.5 text-xs font-medium text-ink-2">{title}</h3>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((id) => (
          <li key={id} title={id} className={cx('rounded px-1.5 py-0.5 text-xs ring-1', cls)}>
            {label(id)}
          </li>
        ))}
      </ul>
    </div>
  );
}
