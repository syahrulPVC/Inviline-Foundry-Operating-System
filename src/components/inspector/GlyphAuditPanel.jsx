import { useMemo, useState } from 'react';
import { ScanLine, CheckCircle2, XCircle, AlertTriangle, Info, Search, Grid3x3 } from 'lucide-react';
import { Card, Empty, QcBadge, cx, fmtBytes } from '../ui.jsx';

const PAGE = 240;

export default function GlyphAuditPanel({ summary, runtime, metrics }) {
  if (!summary) {
    return (
      <Empty icon={ScanLine} title="Belum ada hasil X-Ray untuk font ini.">
        Lampirkan file .otf / .ttf / .woff2 lewat tombol di atas untuk membedah metadata, metrik, kelengkapan karakter, fitur OpenType, dan glyph.
      </Empty>
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Verdict summary={summary} />
        <Metadata summary={summary} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Coverage summary={summary} />
        <Features summary={summary} />
      </div>
      {runtime?.glyphs ? (
        <GlyphGrid glyphs={runtime.glyphs} metrics={metrics} truncated={summary.glyph_scan?.truncated} total={summary.metadata.glyph_count} />
      ) : (
        <Empty icon={Grid3x3} title="Grid glyph memerlukan file font di penyimpanan lokal.">
          Ringkasan X-Ray di atas berasal dari log. Unggah ulang file untuk melihat glyph.
        </Empty>
      )}
    </div>
  );
}

function Verdict({ summary }) {
  const pass = summary.status === 'PASS';
  const icons = { error: XCircle, warn: AlertTriangle, info: Info };
  const tones = { error: 'text-rose-600', warn: 'text-amber-600', info: 'text-sky-600' };
  const order = { error: 0, warn: 1, info: 2 };
  return (
    <Card title="Hasil X-Ray" icon={ScanLine} actions={<span className="font-mono text-[10px] text-zinc-400">{summary.engine}</span>}>
      <div className={cx('flex items-center gap-4 rounded-lg p-4', pass ? 'bg-emerald-50' : 'bg-rose-50')}>
        {pass ? <CheckCircle2 className="size-10 text-emerald-600" /> : <XCircle className="size-10 text-rose-600" />}
        <div>
          <p className={cx('text-2xl font-bold tracking-tight', pass ? 'text-emerald-700' : 'text-rose-700')}>{summary.status}</p>
          <p className="text-xs text-zinc-600">
            {summary.counts.errors} error · {summary.counts.warnings} warning · {summary.counts.info} info
          </p>
        </div>
      </div>
      <ul className="mt-3 max-h-64 space-y-1.5 overflow-y-auto text-xs">
        {[...summary.notes]
          .sort((a, b) => order[a.level] - order[b.level])
          .map((n, i) => {
            const Icon = icons[n.level];
            return (
              <li key={i} className="flex gap-2">
                <Icon className={cx('mt-0.5 size-3.5 shrink-0', tones[n.level])} />
                <span>
                  <span className="font-mono text-[10px] text-zinc-400">{n.code}</span> <span className="text-zinc-700">{n.message}</span>
                </span>
              </li>
            );
          })}
        {summary.notes.length === 0 && <li className="text-zinc-500">Tidak ada catatan teknis.</li>}
      </ul>
    </Card>
  );
}

function Metadata({ summary }) {
  const md = summary.metadata;
  const rows = [
    ['Font Family', md.family],
    ['Subfamily', md.subfamily],
    ['Full Name', md.full_name],
    ['PostScript Name', md.postscript_name],
    ['Version', md.version],
    ['Units Per Em', md.upm],
    ['Glyph Count', md.glyph_count],
    ['Outline', md.outline_format],
    ['Format file', `${summary.file.format} · ${fmtBytes(summary.file.size)}`],
    ['Weight / Width class', `${md.weight_class ?? '—'} / ${md.width_class ?? '—'}`],
    ['Variable', md.is_variable ? md.variable_axes.map((a) => `${a.tag} ${a.min}–${a.max}`).join(', ') : 'Tidak'],
    ['Designer', md.designer],
    ['File', summary.file.name],
  ];
  return (
    <Card title="Metadata">
      <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-1.5 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-zinc-500">{k}</dt>
            <dd className="truncate font-medium text-zinc-900" title={v == null ? '' : String(v)}>
              {v == null || v === '' ? '—' : String(v)}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function CharChip({ c, tone }) {
  return (
    <span className={cx('rounded px-1.5 py-0.5 font-mono text-[11px]', tone)} title={c.unicode}>
      {c.char === ' ' ? '␠' : c.char} <span className="opacity-60">{c.unicode}</span>
    </span>
  );
}

function Coverage({ summary }) {
  const cov = summary.coverage;
  return (
    <Card title="Language / Character Coverage" actions={<QcBadge status={cov.status} />}>
      <p className="mb-3 text-xs text-zinc-500">
        Karakter wajib: <span className="font-semibold text-zinc-900">{cov.required_ok}/{cov.required_total}</span> ({cov.percent}%)
      </p>
      <div className="space-y-3">
        {cov.groups.map((g) => (
          <div key={g.id}>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">{g.label}</span>
              <span className="flex items-center gap-2">
                <span className="font-mono text-zinc-500">
                  {g.ok}/{g.total}
                </span>
                <QcBadge status={g.status} />
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-100">
              <div className={cx('h-full', g.status === 'PASS' ? 'bg-emerald-500' : 'bg-rose-500')} style={{ width: `${g.coverage}%` }} />
            </div>
            {(g.missing.length > 0 || g.empty.length > 0) && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {g.missing.map((c) => (
                  <CharChip key={c.unicode} c={c} tone="bg-rose-100 text-rose-800" />
                ))}
                {g.empty.map((c) => (
                  <CharChip key={c.unicode} c={c} tone="bg-amber-100 text-amber-800" />
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-4 border-t border-zinc-100 pt-3">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Informasional (tidak memengaruhi PASS/FAIL)</p>
        {cov.informational.map((g) => (
          <div key={g.id} className="mb-1.5 flex items-center gap-3 text-xs">
            <span className="w-56 truncate text-zinc-600">{g.label}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-100">
              <div className="h-full bg-sky-500" style={{ width: `${g.coverage}%` }} />
            </div>
            <span className="w-12 text-right font-mono text-zinc-500">{g.coverage}%</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[10px] text-zinc-400">Merah = MISSING (tidak ada di cmap) · Kuning = EMPTY (glyph tanpa kontur)</p>
    </Card>
  );
}

function Features({ summary }) {
  const f = summary.features;
  const highlight = ['liga', 'calt', 'ss01', 'kern', 'swsh', 'salt', 'dlig'];
  return (
    <Card title={`Fitur OpenType (${f.list.length})`}>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {highlight.map((tag) => {
          const on = f.list.some((x) => x.tag === tag);
          return (
            <span key={tag} className={cx('rounded-md px-2 py-1 font-mono text-[11px] font-semibold', on ? 'bg-lime-300 text-zinc-900' : 'bg-zinc-100 text-zinc-400 line-through')}>
              {tag}
            </span>
          );
        })}
      </div>
      {f.list.length ? (
        <ul className="max-h-72 divide-y divide-zinc-100 overflow-y-auto text-xs">
          {f.list.map((x) => (
            <li key={x.tag} className="flex items-center justify-between py-1.5">
              <span>
                <span className="font-mono font-semibold">{x.tag}</span> <span className="text-zinc-500">{x.label}</span>
              </span>
              <span className="font-mono text-[10px] text-zinc-400">{x.tables.join(' + ')}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-zinc-500">Tidak ada tabel GSUB/GPOS.</p>
      )}
      {f.scripts.length > 0 && <p className="mt-3 text-[11px] text-zinc-500">Script: {f.scripts.map((s) => s.trim()).join(', ')}</p>}
    </Card>
  );
}

function GlyphSvg({ glyph, metrics, className }) {
  const asc = Math.max(metrics.ascender ?? 800, glyph.bbox?.yMax ?? 0);
  const desc = Math.min(metrics.descender ?? -200, glyph.bbox?.yMin ?? 0);
  const minX = Math.min(0, glyph.bbox?.xMin ?? 0);
  const maxX = Math.max(glyph.advance_width || 0, glyph.bbox?.xMax ?? 0, (metrics.upm || 1000) * 0.3);
  const w = maxX - minX;
  const h = asc - desc;
  return (
    <svg viewBox={`${minX - w * 0.05} ${-asc} ${w * 1.1} ${h}`} className={className} preserveAspectRatio="xMidYMid meet">
      {glyph.path && (
        <g transform="scale(1,-1)">
          <path d={glyph.path} fill="currentColor" />
        </g>
      )}
    </svg>
  );
}

function GlyphGrid({ glyphs, metrics, truncated, total }) {
  const [filter, setFilter] = useState('unicode');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState(null);

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return glyphs.filter((g) => {
      if (filter === 'unicode' && !g.unicodes.length) return false;
      if (filter === 'unmapped' && g.unicodes.length) return false;
      if (filter === 'empty' && g.path) return false;
      if (!term) return true;
      return (
        g.char === q.trim() ||
        String(g.name ?? '').toLowerCase().includes(term) ||
        g.unicodes.some((u) => u.toLowerCase().includes(term.replace(/^u\+?/, ''))) ||
        String(g.index) === term
      );
    });
  }, [glyphs, filter, q]);

  const sel = selected != null ? glyphs.find((g) => g.index === selected) : list[0];

  return (
    <Card
      title={`Glyph Grid · ${glyphs.length}${truncated ? ` dari ${total}` : ''} glyph`}
      icon={Grid3x3}
      actions={
        <div className="flex items-center gap-2">
          <label className="relative">
            <Search className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-zinc-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Karakter, nama, U+0041, index" className="h-8 w-56 rounded-md border border-zinc-300 pr-2 pl-7 text-xs" />
          </label>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className="h-8 rounded-md border border-zinc-300 px-2 text-xs">
            <option value="unicode">Ber-unicode</option>
            <option value="all">Semua glyph</option>
            <option value="unmapped">Tanpa unicode</option>
            <option value="empty">Tanpa kontur</option>
          </select>
        </div>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-1.5">
            {list.slice(0, limit).map((g) => (
              <button
                key={g.index}
                onClick={() => setSelected(g.index)}
                className={cx(
                  'group flex flex-col items-center rounded-md border p-1 transition',
                  sel?.index === g.index ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 bg-white text-zinc-900 hover:border-zinc-400',
                )}
                title={`${g.name ?? ''} ${g.unicodes.join(' ')}`}
              >
                <GlyphSvg glyph={g} metrics={metrics} className="h-12 w-full" />
                <span className={cx('w-full truncate text-center font-mono text-[9px]', sel?.index === g.index ? 'text-zinc-300' : 'text-zinc-400')}>
                  {g.unicodes[0]?.replace('U+', '') ?? `#${g.index}`}
                </span>
              </button>
            ))}
          </div>
          {list.length > limit && (
            <button onClick={() => setLimit((l) => l + PAGE)} className="mt-3 w-full rounded-md border border-zinc-200 py-2 text-xs text-zinc-600 hover:bg-zinc-50">
              Tampilkan lebih banyak ({list.length - limit} tersisa)
            </button>
          )}
          {list.length === 0 && <p className="py-6 text-center text-xs text-zinc-500">Tidak ada glyph yang cocok.</p>}
        </div>

        {sel && (
          <div className="self-start rounded-lg border border-zinc-200 lg:sticky lg:top-4">
            <div className="checker relative grid h-56 place-items-center border-b border-zinc-200">
              <GlyphSvg glyph={sel} metrics={metrics} className="h-48 w-full text-zinc-900" />
            </div>
            <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 p-3 text-xs">
              <dt className="text-zinc-500">Karakter</dt>
              <dd className="font-semibold">{sel.char ? (sel.char === ' ' ? '␠ (space)' : sel.char) : '—'}</dd>
              <dt className="text-zinc-500">Unicode</dt>
              <dd className="font-mono">{sel.unicodes.length ? sel.unicodes.join(', ') : '— (unmapped)'}</dd>
              <dt className="text-zinc-500">Glyph index</dt>
              <dd className="font-mono">{sel.index}</dd>
              <dt className="text-zinc-500">Glyph name</dt>
              <dd className="truncate font-mono">{sel.name ?? '—'}</dd>
              <dt className="text-zinc-500">Advance width</dt>
              <dd className="font-mono">{sel.advance_width ?? '—'}</dd>
              <dt className="text-zinc-500">Left side bearing</dt>
              <dd className="font-mono">{sel.lsb ?? '—'}</dd>
              <dt className="text-zinc-500">BBox</dt>
              <dd className="font-mono text-[11px]">{sel.bbox ? `${sel.bbox.xMin}, ${sel.bbox.yMin} → ${sel.bbox.xMax}, ${sel.bbox.yMax}` : 'kosong'}</dd>
            </dl>
          </div>
        )}
      </div>
    </Card>
  );
}
