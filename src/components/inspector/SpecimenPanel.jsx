import { useState } from 'react';
import { Sun, Moon, RotateCcw, Megaphone, BadgeCheck, AlignLeft } from 'lucide-react';
import { Card, cx } from '../ui.jsx';
import { useI18n } from '../../i18n/index.jsx';

const CONTEXTS = {
  poster: {
    icon: Megaphone,
    text: 'MIDNIGHT FESTIVAL 2026',
    size: 96,
    tracking: 0,
    leading: 1.0,
  },
  badge: {
    icon: BadgeCheck,
    text: 'Inviline Co.',
    size: 56,
    tracking: 0.02,
    leading: 1.05,
  },
  paragraph: {
    icon: AlignLeft,
    text: 'Huruf yang baik tidak berteriak; ia menuntun mata dari satu kata ke kata berikutnya. The quick brown fox jumps over the lazy dog — 0123456789 (&@#%).',
    size: 18,
    tracking: 0,
    leading: 1.55,
  },
};

const TOGGLEABLE = ['liga', 'dlig', 'calt', 'salt', 'swsh', 'kern', 'smcp', 'onum', 'tnum', 'zero', 'case', 'frac'];

export default function SpecimenPanel({ font, fontFamily, cssStyle = {}, summary }) {
  const { t } = useI18n();
  const [context, setContext] = useState('poster');
  const [text, setText] = useState(CONTEXTS.poster.text);
  const [size, setSize] = useState(CONTEXTS.poster.size);
  const [tracking, setTracking] = useState(CONTEXTS.poster.tracking);
  const [leading, setLeading] = useState(CONTEXTS.poster.leading);
  const [dark, setDark] = useState(true);
  const [features, setFeatures] = useState({});

  const available = (summary?.features?.list ?? []).map((f) => f.tag).filter((t) => TOGGLEABLE.includes(t) || /^(ss|cv)\d\d$/.test(t));

  function switchContext(id) {
    const c = CONTEXTS[id];
    setContext(id);
    setText(c.text);
    setSize(c.size);
    setTracking(c.tracking);
    setLeading(c.leading);
  }

  const featureSettings = Object.entries(features)
    .map(([tag, on]) => `"${tag}" ${on ? 1 : 0}`)
    .join(', ');

  const style = {
    ...cssStyle,
    fontFamily,
    fontSize: `${size}px`,
    letterSpacing: `${tracking}em`,
    lineHeight: leading,
    fontFeatureSettings: featureSettings || 'normal',
  };

  const fg = dark ? 'text-zinc-50' : 'text-zinc-900';
  const bg = dark ? 'bg-zinc-950' : 'bg-white';

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
      <Card bodyClassName="p-0" className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-4 py-2.5">
          <div className="flex gap-1">
            {Object.entries(CONTEXTS).map(([id, c]) => (
              <button
                key={id}
                onClick={() => switchContext(id)}
                className={cx(
                  'flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium',
                  context === id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100',
                )}
              >
                <c.icon className="size-3.5" /> {t(`specimen.ctx_${id}`)}
              </button>
            ))}
          </div>
          <button onClick={() => setDark((d) => !d)} className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100">
            {dark ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
            {dark ? t('specimen.light') : t('specimen.dark')}
          </button>
        </div>

        <div className={cx('min-h-[420px] transition-colors', bg, fg)}>
          {context === 'poster' && (
            <div className="flex min-h-[420px] flex-col justify-between p-10">
              <p className="font-mono text-[11px] uppercase tracking-[0.3em] opacity-50">{font.tracking_code} · {t('specimen.poster_preview')}</p>
              <p style={style} className="break-words">
                {text}
              </p>
              <div className="flex items-end justify-between font-mono text-[11px] uppercase tracking-[0.2em] opacity-50">
                <span>Jakarta · 14.02</span>
                <span>{font.name}</span>
              </div>
            </div>
          )}
          {context === 'badge' && (
            <div className="grid min-h-[420px] place-items-center p-10">
              <div className={cx('grid aspect-square w-[340px] max-w-full place-items-center rounded-full border-4 p-8 text-center', dark ? 'border-lime-400' : 'border-zinc-900')}>
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.35em] opacity-60">Est. 2026</p>
                  <p style={style} className="my-2 break-words">
                    {text}
                  </p>
                  <p className="font-mono text-[10px] uppercase tracking-[0.35em] opacity-60">Type Foundry</p>
                </div>
              </div>
            </div>
          )}
          {context === 'paragraph' && (
            <div className="mx-auto max-w-3xl p-10">
              <p style={{ ...style, fontSize: `${Math.round(size * 1.8)}px`, lineHeight: 1.1 }} className="mb-4 break-words">
                {font.name}
              </p>
              <p style={style} className="break-words">
                {text}
              </p>
              <p style={style} className="mt-4 break-words opacity-70">
                {text}
              </p>
            </div>
          )}
        </div>
      </Card>

      <Card title={t('specimen.controls')}>
        <div className="space-y-4 text-xs">
          <label className="block">
            <span className="font-medium text-zinc-600">{t('specimen.free_text')}</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className="mt-1 w-full rounded-md border border-zinc-300 p-2 text-sm" />
          </label>
          <Slider label={t('specimen.size')} value={size} min={8} max={240} step={1} unit="px" onChange={setSize} />
          <Slider label={t('specimen.tracking')} value={tracking} min={-0.1} max={0.5} step={0.005} unit="em" onChange={setTracking} />
          <Slider label={t('specimen.leading')} value={leading} min={0.7} max={2.5} step={0.05} onChange={setLeading} />
          <button onClick={() => switchContext(context)} className="flex items-center gap-1 text-zinc-500 hover:text-zinc-900">
            <RotateCcw className="size-3" /> {t('specimen.reset_preset', { name: t(`specimen.ctx_${context}`) })}
          </button>

          <div className="border-t border-zinc-100 pt-3">
            <p className="font-medium text-zinc-600">{t('specimen.ot_features')}</p>
            {available.length ? (
              <div className="mt-2 flex flex-wrap gap-1">
                {available.map((tag) => {
                  const state = features[tag];
                  return (
                    <button
                      key={tag}
                      title={t('specimen.feature_cycle')}
                      onClick={() =>
                        setFeatures((f) => {
                          const next = { ...f };
                          if (state === undefined) next[tag] = true;
                          else if (state === true) next[tag] = false;
                          else delete next[tag];
                          return next;
                        })
                      }
                      className={cx(
                        'rounded px-1.5 py-0.5 font-mono text-[11px] ring-1 ring-inset',
                        state === true && 'bg-lime-300 text-zinc-900 ring-lime-400',
                        state === false && 'bg-rose-50 text-rose-700 line-through ring-rose-200',
                        state === undefined && 'bg-white text-zinc-600 ring-zinc-300',
                      )}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="mt-1 text-zinc-400">{summary ? t('specimen.no_toggle') : t('specimen.after_xray')}</p>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

export function Slider({ label, value, min, max, step, unit = '', onChange }) {
  return (
    <label className="block">
      <span className="flex justify-between font-medium text-zinc-600">
        {label}
        <span className="font-mono text-zinc-900">
          {Number(value.toFixed(3))}
          {unit}
        </span>
      </span>
      <input type="range" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-zinc-900" />
    </label>
  );
}
