import { useMemo, useState } from 'react';
import { ScanLine, CheckCircle2, XCircle, AlertTriangle, Info, Search, Grid3x3 } from 'lucide-react';
import { Card, Empty, QcBadge, cx, fmtBytes } from '../ui.jsx';
import { useI18n } from '../../i18n/index.jsx';
import FoundryChecks from '../submissions/FoundryChecks.jsx';

const PAGE = 240;

export default function GlyphAuditPanel({ summary, runtime, metrics }) {
  const { t } = useI18n();
  if (!summary) {
    return (
      <Empty icon={ScanLine} title={t('audit.no_xray')}>
        {t('audit.no_xray_hint')}
      </Empty>
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Verdict summary={summary} />
        <StyleDetection summary={summary} />
      </div>
      {summary.foundry && <FoundryChecks files={[{ name: summary.file.name, foundry: summary.foundry }]} />}
      <Metadata summary={summary} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Coverage summary={summary} />
        <Features summary={summary} />
      </div>
      {runtime?.glyphs ? (
        <GlyphGrid glyphs={runtime.glyphs} metrics={metrics} truncated={summary.glyph_scan?.truncated} total={summary.metadata.glyph_count} />
      ) : (
        <Empty icon={Grid3x3} title={t('audit.grid_needs_file')}>
          {t('audit.grid_needs_file_hint')}
        </Empty>
      )}
    </div>
  );
}

function Verdict({ summary }) {
  const { t, tNote } = useI18n();
  const pass = summary.status === 'PASS';
  const icons = { error: XCircle, warn: AlertTriangle, info: Info };
  const tones = { error: 'text-rose-400', warn: 'text-amber-400', info: 'text-sky-400' };
  const order = { error: 0, warn: 1, info: 2 };
  return (
    <Card title={t('audit.result')} icon={ScanLine} actions={<span className="font-mono text-[10px] text-ink-4">{summary.engine}</span>}>
      <div className={cx('flex items-center gap-4 rounded-lg p-4', pass ? 'bg-emerald-500/10' : 'bg-rose-500/10')}>
        {pass ? <CheckCircle2 className="size-10 text-emerald-400" /> : <XCircle className="size-10 text-rose-400" />}
        <div>
          <p className={cx('text-2xl font-bold tracking-tight', pass ? 'text-emerald-300' : 'text-rose-300')}>{summary.status}</p>
          <p className="text-xs text-ink-2">
            {t('audit.counts', { errors: summary.counts.errors, warnings: summary.counts.warnings, info: summary.counts.info })}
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
                  <span className="font-mono text-[10px] text-ink-4">{n.code}</span> <span className="text-ink-2">{tNote(n)}</span>
                </span>
              </li>
            );
          })}
        {summary.notes.length === 0 && <li className="text-ink-3">{t('audit.no_notes')}</li>}
      </ul>
    </Card>
  );
}

function Metadata({ summary }) {
  const { t, fmtDate } = useI18n();
  const md = summary.metadata;
  const link = (url) =>
    url && /^https?:\/\//i.test(url) ? (
      <a href={url} target="_blank" rel="noreferrer noopener" className="text-sky-300 underline-offset-2 hover:underline">
        {url}
      </a>
    ) : (
      url
    );
  const fsTypeText =
    md.fs_type == null
      ? null
      : `${md.fs_type} (0x${md.fs_type.toString(16).padStart(4, '0')})${md.fs_type_flags?.length ? ' — ' + md.fs_type_flags.map((f) => t(`fstype.${f}`)).join(', ') : ''}`;
  const groups = [
    {
      id: 'naming',
      rows: [
        ['meta.family', md.family],
        ['meta.subfamily', md.subfamily],
        ['meta.full_name', md.full_name],
        ['meta.postscript_name', md.postscript_name],
        ['meta.version', md.version],
        ['meta.unique_id', md.unique_id],
      ],
    },
    {
      id: 'technical',
      rows: [
        ['meta.upm', md.upm],
        ['meta.glyph_count', md.glyph_count],
        ['meta.outline', md.outline_format],
        ['meta.file_format', `${summary.file.format} · ${fmtBytes(summary.file.size)}`],
        ['meta.weight_width', `${md.weight_class ?? '—'} / ${md.width_class ?? '—'}`],
        ['meta.fs_selection', md.fs_selection == null ? null : `0x${md.fs_selection.toString(16).padStart(4, '0')}`],
        ['meta.fs_type', fsTypeText],
        ['meta.variable', md.is_variable ? md.variable_axes.map((a) => `${a.tag} ${a.min}–${a.max}`).join(', ') : t('common.no')],
        ['meta.vendor', md.vendor_id],
        ['meta.file', summary.file.name],
      ],
    },
    {
      id: 'license',
      rows: [
        ['meta.copyright', md.copyright],
        ['meta.trademark', md.trademark],
        ['meta.license', md.license],
        ['meta.license_url', link(md.license_url)],
        ['meta.manufacturer', md.manufacturer],
        ['meta.manufacturer_url', link(md.manufacturer_url)],
        ['meta.designer', md.designer],
        ['meta.designer_url', link(md.designer_url)],
      ],
    },
    {
      id: 'dates',
      rows: [
        ['meta.created', md.created ? fmtDate(md.created) : null],
        ['meta.modified', md.modified ? fmtDate(md.modified) : null],
        ['meta.revision', md.font_revision],
      ],
    },
  ];
  // Ringkasan X-Ray dari engine lama (xray-1.0.0) belum memuat field baru.
  const legacy = !('unique_id' in md);
  return (
    <Card title={t('audit.metadata')} actions={legacy ? <span className="text-[11px] text-amber-300">{t('audit.legacy_report')}</span> : null}>
      <div className="grid gap-x-8 gap-y-4 lg:grid-cols-2">
        {groups.map((g) => (
          <div key={g.id}>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-4">{t(`meta.group_${g.id}`)}</p>
            <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-1.5 text-xs">
              {g.rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-ink-3">{t(k)}</dt>
                  <dd className={cx('font-medium break-words text-ink', k === 'meta.license' && 'max-h-24 overflow-y-auto font-normal')} title={typeof v === 'string' ? v : undefined}>
                    {v == null || v === '' ? '—' : v}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </Card>
  );
}

function StyleDetection({ summary }) {
  const { t } = useI18n();
  const d = summary.style;
  if (!d) {
    return (
      <Card title={t('audit.style_detection')}>
        <p className="text-xs text-ink-3">{t('audit.legacy_report')}</p>
      </Card>
    );
  }
  const rows = [
    [t('style.detected_name'), d.name],
    [t('style.classification'), d.classification],
    [t('style.raw_subfamily'), d.raw_subfamily],
    [t('style.weight'), `${d.weight} · ${d.weight_name}`],
    [t('style.width'), `${d.width} (${d.width_class})`],
    [t('style.italic'), d.italic ? (d.oblique ? 'Oblique' : t('common.yes')) : t('common.no')],
    [t('style.tags'), d.decorations?.join(', ') || '—'],
    [t('style.variable'), d.is_variable ? d.axes.map((a) => `${a.tag} ${a.min}–${a.max}`).join(', ') : t('common.no')],
    [t('style.confidence'), t(`style.conf_${d.confidence}`)],
  ];
  return (
    <Card title={t('audit.style_detection')}>
      <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-1.5 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-3">{k}</dt>
            <dd className="font-medium text-ink">{v ?? '—'}</dd>
          </div>
        ))}
      </dl>
      {d.named_instances?.length > 0 && (
        <p className="mt-3 text-[11px] text-ink-3">
          {t('style.instances')}: {d.named_instances.map((i) => i.name ?? '?').join(', ')}
        </p>
      )}
      {d.custom && <p className="mt-2 text-[11px] text-violet-300">{t('style.custom_hint', { tokens: d.unknown_tokens.join(', ') })}</p>}
      <p className="mt-3 text-[11px] text-ink-4">
        {t('styles.detection_sources')}: {[d.sources?.weight, d.sources?.width, ...(d.sources?.italic ?? [])].filter(Boolean).join(' · ') || '—'}
      </p>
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
  const { t } = useI18n();
  const cov = summary.coverage;
  return (
    <Card title={t('audit.coverage')} actions={<QcBadge status={cov.status} />}>
      <p className="mb-3 text-xs text-ink-3">
        {t('audit.required_chars')}: <span className="font-semibold text-ink">{cov.required_ok}/{cov.required_total}</span> ({cov.percent}%)
      </p>
      <div className="space-y-3">
        {cov.groups.map((g) => (
          <div key={g.id}>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">{t(`coverage.${g.id}`)}</span>
              <span className="flex items-center gap-2">
                <span className="font-mono text-ink-3">
                  {g.ok}/{g.total}
                </span>
                <QcBadge status={g.status} />
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-steel">
              <div className={cx('h-full', g.status === 'PASS' ? 'bg-emerald-500' : 'bg-rose-500')} style={{ width: `${g.coverage}%` }} />
            </div>
            {(g.missing.length > 0 || g.empty.length > 0) && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {g.missing.map((c) => (
                  <CharChip key={c.unicode} c={c} tone="bg-rose-500/15 text-rose-200" />
                ))}
                {g.empty.map((c) => (
                  <CharChip key={c.unicode} c={c} tone="bg-amber-500/15 text-amber-200" />
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-4 border-t border-line-soft pt-3">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-4">{t('audit.informational')}</p>
        {cov.informational.map((g) => (
          <div key={g.id} className="mb-1.5 flex items-center gap-3 text-xs">
            <span className="w-56 truncate text-ink-2">{t(`coverage.${g.id}`)}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-steel">
              <div className="h-full bg-sky-500" style={{ width: `${g.coverage}%` }} />
            </div>
            <span className="w-12 text-right font-mono text-ink-3">{g.coverage}%</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[10px] text-ink-4">{t('audit.legend')}</p>
    </Card>
  );
}

function Features({ summary }) {
  const { t } = useI18n();
  const f = summary.features;
  const highlight = ['liga', 'calt', 'ss01', 'kern', 'swsh', 'salt', 'dlig'];
  return (
    <Card title={t('audit.features', { count: f.list.length })}>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {highlight.map((tag) => {
          const on = f.list.some((x) => x.tag === tag);
          return (
            <span key={tag} className={cx('rounded-md px-2 py-1 font-mono text-[11px] font-semibold', on ? 'bg-lime-400 text-forge' : 'bg-steel text-ink-4 line-through')}>
              {tag}
            </span>
          );
        })}
      </div>
      {f.list.length ? (
        <ul className="max-h-72 divide-y divide-line-soft overflow-y-auto text-xs">
          {f.list.map((x) => (
            <li key={x.tag} className="flex items-center justify-between py-1.5">
              <span>
                <span className="font-mono font-semibold">{x.tag}</span> <span className="text-ink-3">{x.label === 'Fitur lain' ? t('audit.feature_other') : x.label}</span>
              </span>
              <span className="font-mono text-[10px] text-ink-4">{x.tables.join(' + ')}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-ink-3">{t('audit.no_gsub_gpos')}</p>
      )}
      {f.scripts.length > 0 && <p className="mt-3 text-[11px] text-ink-3">Script: {f.scripts.map((s) => s.trim()).join(', ')}</p>}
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
  const { t } = useI18n();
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
      title={t('audit.grid_title', { count: glyphs.length, of: truncated ? t('audit.grid_of', { total }) : '' })}
      icon={Grid3x3}
      actions={
        <div className="flex items-center gap-2">
          <label className="relative">
            <Search className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-ink-4" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('audit.grid_search')} className="h-8 w-56 rounded-md border border-line-strong pr-2 pl-7 text-xs" />
          </label>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className="h-8 rounded-md border border-line-strong px-2 text-xs">
            <option value="unicode">{t('audit.filter_unicode')}</option>
            <option value="all">{t('audit.filter_all')}</option>
            <option value="unmapped">{t('audit.filter_unmapped')}</option>
            <option value="empty">{t('audit.filter_empty')}</option>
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
                  sel?.index === g.index ? 'border-chrome bg-chrome text-forge' : 'border-line bg-panel text-ink hover:border-line-bright',
                )}
                title={`${g.name ?? ''} ${g.unicodes.join(' ')}`}
              >
                <GlyphSvg glyph={g} metrics={metrics} className="h-12 w-full" />
                <span className={cx('w-full truncate text-center font-mono text-[9px]', sel?.index === g.index ? 'text-steel-4' : 'text-ink-4')}>
                  {g.unicodes[0]?.replace('U+', '') ?? `#${g.index}`}
                </span>
              </button>
            ))}
          </div>
          {list.length > limit && (
            <button onClick={() => setLimit((l) => l + PAGE)} className="mt-3 w-full rounded-md border border-line py-2 text-xs text-ink-2 hover:bg-panel-2">
              {t('audit.show_more', { count: list.length - limit })}
            </button>
          )}
          {list.length === 0 && <p className="py-6 text-center text-xs text-ink-3">{t('audit.no_glyph_match')}</p>}
        </div>

        {sel && (
          <div className="self-start rounded-lg border border-line lg:sticky lg:top-4">
            <div className="checker relative grid h-56 place-items-center border-b border-line">
              <GlyphSvg glyph={sel} metrics={metrics} className="h-48 w-full text-ink" />
            </div>
            <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 p-3 text-xs">
              <dt className="text-ink-3">{t('glyph.char')}</dt>
              <dd className="font-semibold">{sel.char ? (sel.char === ' ' ? `␠ (${t('glyph.space')})` : sel.char) : '—'}</dd>
              <dt className="text-ink-3">{t('glyph.unicode')}</dt>
              <dd className="font-mono">{sel.unicodes.length ? sel.unicodes.join(', ') : `— (${t('glyph.unmapped')})`}</dd>
              <dt className="text-ink-3">{t('glyph.index')}</dt>
              <dd className="font-mono">{sel.index}</dd>
              <dt className="text-ink-3">{t('glyph.name')}</dt>
              <dd className="truncate font-mono">{sel.name ?? '—'}</dd>
              <dt className="text-ink-3">{t('glyph.advance')}</dt>
              <dd className="font-mono">{sel.advance_width ?? '—'}</dd>
              <dt className="text-ink-3">{t('glyph.lsb')}</dt>
              <dd className="font-mono">{sel.lsb ?? '—'}</dd>
              <dt className="text-ink-3">{t('glyph.bbox')}</dt>
              <dd className="font-mono text-[11px]">{sel.bbox ? `${sel.bbox.xMin}, ${sel.bbox.yMin} → ${sel.bbox.xMax}, ${sel.bbox.yMax}` : t('glyph.empty')}</dd>
            </dl>
          </div>
        )}
      </div>
    </Card>
  );
}
