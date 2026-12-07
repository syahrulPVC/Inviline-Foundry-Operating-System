import { useState } from 'react';
import { STYLE_CATEGORIES } from '../../data/schema.js';
import { Type, Layers, Ruler, Grid3x3, Loader2, AlertTriangle, ArrowLeft } from 'lucide-react';
import storage from '../../services/storageService.js';
import { useEntity, useFontRuntime } from '../../hooks/useStore.js';
import { StageSelect, QcBadge, CATEGORY_FALLBACK, cx, fmtDateTime } from '../ui.jsx';
import UploadXrayButton from '../UploadXrayButton.jsx';
import SpecimenPanel from './SpecimenPanel.jsx';
import WaterfallPanel from './WaterfallPanel.jsx';
import MetricsPanel from './MetricsPanel.jsx';
import GlyphAuditPanel from './GlyphAuditPanel.jsx';

const TABS = [
  { id: 'specimen', label: 'Live Specimen', icon: Type },
  { id: 'waterfall', label: 'Waterfall', icon: Layers },
  { id: 'metrics', label: 'Metrics & Pair Check', icon: Ruler },
  { id: 'glyphs', label: 'Glyph & X-Ray Audit', icon: Grid3x3 },
];

/** Metrik estimasi untuk font tanpa file (seed) — ditandai jelas di UI. */
const ESTIMATED_METRICS = { upm: 1000, ascender: 800, descender: -200, cap_height: 700, x_height: 500, baseline: 0, estimated: true };

export default function FontInspector({ font, navigate }) {
  const [tab, setTab] = useState('specimen');
  const { runtime, loading } = useFontRuntime(font);
  const releases = useEntity('font_releases_and_xray');
  const latest = releases.find((r) => r.id === font.latest_release_id) ?? null;

  const summary = runtime?.summary ?? latest?.xray_report ?? null;
  const fontFamily = runtime?.cssFamily ? `"${runtime.cssFamily}", ${CATEGORY_FALLBACK[font.category]}` : CATEGORY_FALLBACK[font.category];
  const metrics = summary?.metrics ?? ESTIMATED_METRICS;
  const usingFallback = !runtime?.cssFamily;

  const ctx = { font, fontFamily, metrics, summary, runtime, usingFallback };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <button onClick={() => navigate('catalog')} className="mb-3 flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900">
          <ArrowLeft className="size-3" /> Semua font
        </button>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-xs font-semibold text-lime-400">{font.tracking_code}</span>
              <select
                value={font.category}
                onChange={(e) => storage.update('fonts', font.id, { category: e.target.value })}
                className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs font-medium text-zinc-600"
                title="Kategori gaya"
              >
                {STYLE_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              {summary && <QcBadge status={summary.status} />}
            </div>
            <h2 className="mt-2 truncate text-2xl font-semibold tracking-tight">{font.name}</h2>
            <p className="mt-1 text-sm text-zinc-500">
              {summary ? (
                <>
                  {summary.metadata.family} · {summary.metadata.subfamily} · {summary.metadata.version ?? '—'} · {summary.file.format}
                </>
              ) : (
                font.description || 'Belum ada file asli.'
              )}
            </p>
            <MoodTags font={font} />
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              Stage
              <StageSelect value={font.stage_status} onChange={(v) => storage.update('fonts', font.id, { stage_status: v })} />
            </div>
            <UploadXrayButton targetFontId={font.id} size="sm" variant="secondary" label={font.has_binary ? 'Upload versi baru & X-Ray' : 'Lampirkan file & X-Ray'} />
            {latest && <p className="text-[11px] text-zinc-400">X-Ray terakhir {fmtDateTime(latest.created_at)}</p>}
          </div>
        </div>
        {loading && (
          <p className="mt-3 flex items-center gap-2 text-xs text-zinc-500">
            <Loader2 className="size-3 animate-spin" /> Memuat file font dari penyimpanan lokal & menjalankan X-Ray…
          </p>
        )}
        {usingFallback && !loading && (
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            Preview memakai font sistem pengganti untuk kategori {font.category}; metrik adalah estimasi. Lampirkan file .otf/.ttf/.woff2 untuk inspeksi nyata.
          </p>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 rounded-xl border border-zinc-200 bg-white p-1 shadow-sm">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={cx(
              'flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              tab === id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100',
            )}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>

      {tab === 'specimen' && <SpecimenPanel {...ctx} />}
      {tab === 'waterfall' && <WaterfallPanel {...ctx} />}
      {tab === 'metrics' && <MetricsPanel {...ctx} />}
      {tab === 'glyphs' && <GlyphAuditPanel {...ctx} />}
    </div>
  );
}

function MoodTags({ font }) {
  const [draft, setDraft] = useState('');
  const tags = font.mood_tags ?? [];
  const save = (next) => storage.update('fonts', font.id, { mood_tags: next });
  function add(e) {
    e.preventDefault();
    const t = draft.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-');
    if (t && !tags.includes(t)) save([...tags, t]);
    setDraft('');
  }
  return (
    <form onSubmit={add} className="mt-2 flex flex-wrap items-center gap-1">
      {tags.map((t) => (
        <button key={t} type="button" onClick={() => save(tags.filter((x) => x !== t))} title="Hapus tag" className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-600 hover:bg-rose-50 hover:text-rose-700 hover:line-through">
          #{t}
        </button>
      ))}
      <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="+ mood tag" className="h-6 w-24 rounded-full border border-dashed border-zinc-300 px-2 text-[11px] focus:border-zinc-500 focus:outline-none" />
    </form>
  );
}
