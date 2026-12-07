import { useState } from 'react';
import { Sparkles, ClipboardCopy, Link2, ScanLine, Check } from 'lucide-react';
import storage from '../services/storageService.js';
import { useEntity } from '../hooks/useStore.js';
import { PageHeader, Card, Empty, StageBadge, PhaseBadge, QcBadge, cx } from '../components/ui.jsx';

export default function MarketingKit({ fontId, navigate }) {
  const fonts = useEntity('fonts');
  const kits = useEntity('marketing_kits');
  const [copied, setCopied] = useState(false);

  const candidates = [...fonts].sort((a, b) => a.tracking_code.localeCompare(b.tracking_code));
  const font = fonts.find((f) => f.id === fontId) ?? candidates.find((f) => kits.some((k) => k.font_id === f.id)) ?? candidates[0];
  const kit = font ? kits.find((k) => k.font_id === font.id) : null;
  const facts = kit?.tech_facts;

  const factsJson = facts ? JSON.stringify({ tracking_code: font.tracking_code, name: font.name, category: font.category, mood_tags: font.mood_tags, ...facts }, null, 2) : '';

  async function copyFacts() {
    try {
      await navigator.clipboard.writeText(factsJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard tidak tersedia */
    }
  }

  return (
    <div>
      <PageHeader
        index={4}
        title="Marketing Kit & Copy Hub"
        subtitle="Fakta teknis otomatis dari hasil X-Ray — fondasi untuk listing marketplace & generator copy."
        actions={
          <select value={font?.id ?? ''} onChange={(e) => navigate('marketing', e.target.value)} className="h-9 rounded-lg border border-zinc-300 bg-white px-3 text-sm">
            {candidates.map((f) => (
              <option key={f.id} value={f.id}>
                {f.tracking_code} · {f.name} {kits.some((k) => k.font_id === f.id) ? '' : '(belum X-Ray)'}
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
              <select value={kit.status} onChange={(e) => storage.update('marketing_kits', kit.id, { status: e.target.value })} className="rounded-md border border-zinc-300 px-2 py-1 text-xs">
                <option value="DRAFT">Kit: Draft</option>
                <option value="READY">Kit: Ready</option>
              </select>
            )}
          </div>
        )}

        {!facts ? (
          <Empty icon={ScanLine} title="Belum ada fakta teknis untuk font ini.">
            Fakta teknis dibuat otomatis setelah file font di-X-Ray.{' '}
            {font && (
              <button className="font-medium text-zinc-900 underline" onClick={() => navigate('catalog', font.id)}>
                Buka di Lab Inspector →
              </button>
            )}
          </Empty>
        ) : (
          <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
            <Card
              title="Fakta teknis (tersinkron dari X-Ray)"
              icon={Link2}
              actions={
                <button onClick={copyFacts} className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900">
                  {copied ? <Check className="size-3.5 text-emerald-600" /> : <ClipboardCopy className="size-3.5" />} {copied ? 'Tersalin' : 'Salin JSON'}
                </button>
              }
            >
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Fact label="Glyph" value={facts.glyph_count} />
                <Fact label="Format" value={facts.file_format} />
                <Fact label="Versi" value={facts.version ?? '—'} />
                <Fact label="Coverage wajib" value={`${facts.required_coverage_percent}%`} />
              </div>
              <ul className="mt-4 space-y-1.5 text-sm">
                {facts.bullets.map((b) => (
                  <li key={b} className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-lime-500" /> {b}
                  </li>
                ))}
              </ul>
              <div className="mt-4 border-t border-zinc-100 pt-3">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Fitur OpenType</p>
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
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Dukungan bahasa/karakter</p>
                <p className="text-xs text-zinc-700">{facts.language_support.join(' · ')}</p>
              </div>
              <details className="mt-4">
                <summary className="cursor-pointer text-xs text-zinc-500">Struktur data mentah (input generator Fase 3)</summary>
                <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-[11px] text-lime-200">{factsJson}</pre>
              </details>
            </Card>

            <Card title="Generator Copy AI" icon={Sparkles} actions={<PhaseBadge phase={3} />} className="border-dashed">
              <p className="text-xs text-zinc-500">Di Fase 3, fakta teknis di samping + mood tags akan dikirim ke model AI untuk menghasilkan draf copy. Hasil disimpan di <span className="font-mono">marketing_kits.copy_drafts</span>.</p>
              <div className="mt-4 space-y-2">
                {['Judul listing marketplace (≤ 80 karakter)', 'Deskripsi produk (Creative Market / Etsy)', 'Caption Instagram + hashtag', 'Bullet "What\'s included"', 'Alt text specimen'].map((t) => (
                  <div key={t} className="flex items-center justify-between rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-500">
                    {t}
                    <span className="font-mono text-[10px] text-zinc-400">template</span>
                  </div>
                ))}
              </div>
              <button disabled className={cx('mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-200 py-2 text-sm font-medium text-zinc-500')}>
                <Sparkles className="size-4" /> Generate copy (Fase 3)
              </button>
            </Card>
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
