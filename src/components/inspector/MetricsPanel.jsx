import { useState } from 'react';
import { Card, cx } from '../ui.jsx';
import { Slider } from './SpecimenPanel.jsx';
import standards from '../../data/glyphStandards.json';
import { useI18n } from '../../i18n/index.jsx';

const LINES = [
  { key: 'ascender', label: 'Ascender', color: '#a1a1aa', dash: '2 4' },
  { key: 'cap_height', label: 'Cap Height', color: '#d4d4d8', dash: '10 4' },
  { key: 'x_height', label: 'x-Height', color: '#d4d4d8', dash: '6 4' },
  { key: 'baseline', label: 'Baseline', color: '#ffffff', dash: '' },
  { key: 'descender', label: 'Descender', color: '#a1a1aa', dash: '2 4 8 4' },
];

export default function MetricsPanel({ fontFamily, cssStyle = {}, metrics, summary }) {
  const { t } = useI18n();
  const [text, setText] = useState('Hxbdpg Typography');
  const [size, setSize] = useState(140);
  const [visible, setVisible] = useState(() => Object.fromEntries(LINES.map((l) => [l.key, true])));
  const [kerning, setKerning] = useState(true);
  const [pairSize, setPairSize] = useState(96);

  const upm = metrics.upm || 1000;
  const scale = size / upm;
  const top = Math.max(metrics.ascender ?? 800, metrics.cap_height ?? 0);
  const bottom = Math.min(metrics.descender ?? -200, 0);
  const pad = 24;
  const baselineY = pad + top * scale;
  const height = Math.ceil(baselineY + -bottom * scale + pad);
  const y = (v) => baselineY - v * scale;

  const kernMap = new Map();
  for (const p of summary?.pair_kerning?.presets ?? []) kernMap.set(p.preset, p.pairs);

  return (
    <div className="space-y-4">
      <Card
        title={t('metrics.title')}
        actions={metrics.estimated ? <span className="text-[11px] text-amber-300">{t('metrics.estimated')}</span> : <span className="font-mono text-[11px] text-ink-4">UPM {upm}</span>}
        bodyClassName="p-0"
      >
        <div className="flex flex-wrap items-center gap-3 border-b border-line-soft px-4 py-2.5">
          <input value={text} onChange={(e) => setText(e.target.value)} className="h-8 w-64 rounded-md border border-line-strong px-2 text-sm" />
          <div className="w-48">
            <Slider label={t('metrics.size')} value={size} min={40} max={260} step={1} unit="px" onChange={setSize} />
          </div>
          <div className="flex flex-wrap gap-1">
            {LINES.map((l) => (
              <button
                key={l.key}
                onClick={() => setVisible((v) => ({ ...v, [l.key]: !v[l.key] }))}
                className={cx('flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium ring-1 ring-inset', visible[l.key] ? 'bg-panel ring-line-strong' : 'bg-steel text-ink-4 ring-transparent')}
              >
                <span className="size-2 rounded-full" style={{ background: l.color, opacity: visible[l.key] ? 1 : 0.3 }} /> {t(`metrics.${l.key}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <svg width="100%" height={height} className="block min-w-[700px] bg-forge text-ink">
            {LINES.map((l) => {
              const v = metrics[l.key];
              if (!visible[l.key] || v == null) return null;
              return (
                <g key={l.key}>
                  <line x1="0" x2="100%" y1={y(v)} y2={y(v)} stroke={l.color} strokeWidth={l.key === 'baseline' ? 1.5 : 1} strokeDasharray={l.dash} />
                  <text x="8" y={y(v) - 4} fill={l.color} fontSize="10" fontFamily="ui-monospace, monospace">
                    {t(`metrics.${l.key}`)} {v}
                  </text>
                </g>
              );
            })}
            <text x="150" y={baselineY} fontSize={size} style={{ ...cssStyle, fontFamily, fontKerning: 'normal' }} fill="currentColor">
              {text}
            </text>
          </svg>
        </div>
        <div className="grid grid-cols-2 gap-px border-t border-line-soft bg-steel text-xs sm:grid-cols-5">
          {LINES.map((l) => (
            <div key={l.key} className="bg-panel px-4 py-2">
              <p className="text-[11px] text-ink-3">{t(`metrics.${l.key}`)}</p>
              <p className="font-mono font-semibold" style={{ color: l.color }}>
                {metrics[l.key] ?? '—'}
                {metrics[l.key] != null && <span className="ml-1 font-normal text-ink-4">({Math.round((metrics[l.key] / upm) * 1000) / 10}%)</span>}
              </p>
              {metrics.sources?.[l.key] && <p className="text-[10px] text-ink-4">{sourceLabel(metrics.sources[l.key], t)}</p>}
            </div>
          ))}
        </div>
      </Card>

      <Card
        title={t('metrics.pair_title')}
        actions={
          <div className="flex items-center gap-3">
            <div className="w-40">
              <Slider label={t('metrics.size')} value={pairSize} min={32} max={200} step={1} unit="px" onChange={setPairSize} />
            </div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-ink-2">
              <input type="checkbox" checked={kerning} onChange={(e) => setKerning(e.target.checked)} className="accent-lime-400" /> {t('metrics.kerning_on')}
            </label>
          </div>
        }
      >
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {standards.kerningPairPresets.map((preset) => {
            const pairs = kernMap.get(preset);
            return (
              <div key={preset} className="overflow-hidden rounded-lg border border-line">
                <div className="checker grid h-36 place-items-center">
                  <span style={{ ...cssStyle, fontFamily, fontSize: `${pairSize}px`, lineHeight: 1, fontKerning: kerning ? 'normal' : 'none', fontFeatureSettings: kerning ? 'normal' : '"kern" 0' }} className="whitespace-nowrap">
                    {preset}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-line-soft bg-panel-2 px-2 py-1.5 font-mono text-[11px]">
                  <span className="font-semibold">{preset}</span>
                  <span className="text-ink-3">
                    {pairs
                      ? pairs.map((p) => (p.value == null ? '?' : p.value > 0 ? `+${p.value}` : p.value)).join(' / ')
                      : '—'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-[11px] text-ink-3">
          {t('metrics.pair_note')}
          {summary?.pair_kerning?.unreadable_lookups && ` ${t('metrics.pair_unreadable')}`}
        </p>
      </Card>
    </div>
  );
}

/** Sumber metrik dari worker (teks ID) → label dalam bahasa UI. */
function sourceLabel(src, t) {
  if (src === 'tidak tersedia') return t('metrics.source_none');
  const m = /^bbox glyph "(.)"$/.exec(src);
  if (m) return t('metrics.source_bbox', { glyph: m[1] });
  return src;
}
