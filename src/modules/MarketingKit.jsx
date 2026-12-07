import { useState } from 'react';
import { Sparkles, ClipboardCopy, Link2, ScanLine, Check, Store } from 'lucide-react';
import storage from '../services/storageService.js';
import { useEntity } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { buildFactBullets, coverageLabel } from '../utils/techFacts.js';
import { PageHeader, Card, Empty, StageBadge, PhaseBadge, QcBadge, CHANNEL_STATUS_META, cx } from '../components/ui.jsx';

export default function MarketingKit({ fontId, navigate }) {
  const { t, fmtDate } = useI18n();
  const fonts = useEntity('fonts');
  const kits = useEntity('marketing_kits');
  const [copied, setCopied] = useState(false);

  const candidates = [...fonts].sort((a, b) => a.tracking_code.localeCompare(b.tracking_code));
  const font = fonts.find((f) => f.id === fontId) ?? candidates.find((f) => kits.some((k) => k.font_id === f.id)) ?? candidates[0];
  const kit = font ? kits.find((k) => k.font_id === font.id) : null;
  const facts = kit?.tech_facts;
  const familyStyles = (font?.styles ?? []).map((s) => s.name);

  const factsJson = facts
    ? JSON.stringify(
        {
          tracking_code: font.tracking_code,
          name: font.name,
          category: font.category,
          mood_tags: font.mood_tags,
          ...facts,
          family_styles: familyStyles,
          channels: (font.channels ?? []).filter((c) => c.status === 'LIVE').map((c) => ({ name: c.name, url: c.url || null })),
        },
        null,
        2,
      )
    : '';

  async function copyFacts() {
    try {
      await navigator.clipboard.writeText(factsJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard tidak tersedia */
    }
  }

  const templates = ['listing_title', 'description', 'caption', 'included', 'alt_text'];

  return (
    <div>
      <PageHeader
        index={4}
        title={t('nav.marketing')}
        subtitle={t('marketing.subtitle')}
        actions={
          <select value={font?.id ?? ''} onChange={(e) => navigate('marketing', e.target.value)} className="h-9 rounded-lg border border-zinc-300 bg-white px-3 text-sm" aria-label={t('marketing.pick_font')}>
            {candidates.map((f) => (
              <option key={f.id} value={f.id}>
                {f.tracking_code} · {f.name} {kits.some((k) => k.font_id === f.id) ? '' : t('marketing.no_xray_suffix')}
              </option>
            ))}
          </select>
        }
      />
      <div className="space-y-6 p-8">
        {font && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-xs font-semibold text-lime-400">{font.tracking_code}</span>
            <span className="text-lg font-semibold">{font.name}</span>
            <StageBadge status={font.stage_status} />
            {facts && <QcBadge status={facts.qc_status} />}
            {kit && (
              <select value={kit.status} onChange={(e) => storage.update('marketing_kits', kit.id, { status: e.target.value })} className="rounded-md border border-zinc-300 px-2 py-1 text-xs" aria-label={t('marketing.kit_status')}>
                <option value="DRAFT">{t('marketing.kit_draft')}</option>
                <option value="READY">{t('marketing.kit_ready')}</option>
              </select>
            )}
          </div>
        )}

        {!facts ? (
          <Empty icon={ScanLine} title={t('marketing.no_facts')}>
            {t('marketing.no_facts_hint')}{' '}
            {font && (
              <button className="font-medium text-zinc-900 underline" onClick={() => navigate('catalog', font.id)}>
                {t('marketing.open_lab')}
              </button>
            )}
          </Empty>
        ) : (
          <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
            <Card
              title={t('marketing.facts_title')}
              icon={Link2}
              actions={
                <button onClick={copyFacts} className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900">
                  {copied ? <Check className="size-3.5 text-emerald-600" /> : <ClipboardCopy className="size-3.5" />} {copied ? t('marketing.copied') : t('marketing.copy_json')}
                </button>
              }
            >
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Fact label={t('marketing.fact_styles')} value={familyStyles.length} />
                <Fact label={t('marketing.fact_glyphs')} value={facts.glyph_count} />
                <Fact label={t('marketing.fact_version')} value={facts.version ?? '—'} />
                <Fact label={t('marketing.fact_coverage')} value={`${facts.required_coverage_percent}%`} />
              </div>
              <ul className="mt-4 space-y-1.5 text-sm">
                {buildFactBullets(facts, t, familyStyles).map((b) => (
                  <li key={b} className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-lime-500" /> {b}
                  </li>
                ))}
              </ul>
              <div className="mt-4 border-t border-zinc-100 pt-3">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">{t('marketing.ot_features')}</p>
                <div className="flex flex-wrap gap-1">
                  {facts.opentype_features.map((f) => (
                    <span key={f.tag} title={f.label} className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px]">
                      {f.tag}
                    </span>
                  ))}
                  {!facts.opentype_features.length && <span className="text-xs text-zinc-500">—</span>}
                </div>
              </div>
              <div className="mt-3 border-t border-zinc-100 pt-3">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">{t('marketing.languages')}</p>
                <p className="text-xs text-zinc-700">{facts.language_support.map((l) => coverageLabel(l, t)).join(' · ')}</p>
              </div>
              {(facts.license || facts.license_url) && (
                <div className="mt-3 border-t border-zinc-100 pt-3">
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">{t('meta.license')}</p>
                  <p className="line-clamp-3 text-xs text-zinc-700">{facts.license ?? facts.license_url}</p>
                </div>
              )}
              <details className="mt-4">
                <summary className="cursor-pointer text-xs text-zinc-500">{t('marketing.raw')}</summary>
                <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-[11px] text-lime-200">{factsJson}</pre>
              </details>
            </Card>

            <div className="space-y-6">
              <Card title={t('marketing.channels')} icon={Store}>
                <ul className="space-y-1.5 text-xs">
                  {(font.channels ?? []).map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">{c.name}</span>
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-zinc-400">{c.live_date ? fmtDate(c.live_date) : c.scheduled_date ? fmtDate(c.scheduled_date) : ''}</span>
                        <span className={cx('rounded-full px-2 py-0.5 text-[10px] font-semibold', CHANNEL_STATUS_META[c.status])}>{t(`channel_status.${c.status}`)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <button onClick={() => navigate('catalog', font.id, 'schedule')} className="mt-3 text-xs text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline">
                  {t('marketing.edit_channels')}
                </button>
              </Card>

              <Card title={t('marketing.ai_title')} icon={Sparkles} actions={<PhaseBadge phase={3} />} className="border-dashed">
                <p className="text-xs text-zinc-500">{t('marketing.ai_intro')}</p>
                <div className="mt-4 space-y-2">
                  {templates.map((k) => (
                    <div key={k} className="flex items-center justify-between rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-500">
                      {t(`marketing.tpl_${k}`)}
                      <span className="font-mono text-[10px] text-zinc-400">template</span>
                    </div>
                  ))}
                </div>
                <button disabled className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-200 py-2 text-sm font-medium text-zinc-500">
                  <Sparkles className="size-4" /> {t('marketing.ai_button')}
                </button>
              </Card>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Fact({ label, value }) {
  return (
    <div className="rounded-lg bg-zinc-50 px-3 py-2">
      <p className="text-[11px] text-zinc-500">{label}</p>
      <p className="font-mono text-base font-semibold">{value}</p>
    </div>
  );
}
