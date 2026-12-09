import { useEffect, useRef, useState } from 'react';
import { ImageUp, Loader2, RotateCcw, ScanSearch, Crosshair, SlidersHorizontal, TriangleAlert, ListOrdered, Lock, Eye, Scan, FlaskConical, Undo2, CircleCheck, Bug } from 'lucide-react';
import { Card, Button, Empty, cx } from '../ui.jsx';
import { useToast } from '../Toaster.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { analyzeImageAgainstCatalog, ensureCatalogIndex, makeSampleImage, maskInkBox, preprocessImage, segmentBlobs, PREPROCESS_DEFAULTS } from '../../services/fontWatchdog.js';
import { Dropzone, SubScore } from './shared.jsx';
import { MatchRow } from './FontForensicsPanel.jsx';

const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp'];
const MAX_W = 1600;
const MAX_H = 600;
const MIN_H = 96; // crop kecil diperbesar dulu agar ambang & segmentasi stabil

const SAMPLES = [
  { id: 'poster', text: 'Brave Wolf 2026', label: 'watchdog.fb_sample_poster' },
  { id: 'paper', text: 'Kopi Senja Manis', label: 'watchdog.fb_sample_paper' },
  { id: 'small', text: 'Hamburgefonstiv 42', label: 'watchdog.fb_sample_small' },
];

/**
 * Ambil area crop (piksel asli) → canvas ternormalisasi: crop besar diperkecil,
 * crop kecil diperbesar (maks 4×) sehingga tinggi kerja ≥ MIN_H.
 */
function cropCanvas(img, crop) {
  let s = Math.min(1, MAX_W / crop.w, MAX_H / crop.h);
  if (crop.h * s < MIN_H) s = Math.min(MIN_H / crop.h, 4, MAX_W / crop.w);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(crop.w * s));
  c.height = Math.max(1, Math.round(crop.h * s));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, c.width, c.height);
  return { canvas: c, scale: s };
}

function Segmented({ value, onChange, options, label }) {
  return (
    <div className="grid gap-1 rounded-lg bg-field p-1 ring-1 ring-line" role="group" aria-label={label}>
      {options.map(([k, text]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => onChange(k)}
          className={cx('rounded-md px-2.5 py-1.5 text-left text-xs', value === k ? 'bg-chrome font-semibold text-forge' : 'text-ink-3 hover:bg-steel hover:text-ink')}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function Slider({ id, label, value, display, min, max, step = 1, disabled, onChange, extra }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-ink-2">
          {label} <span className="font-mono text-ink-4">{display ?? value}</span>
        </label>
        {extra}
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-lime-400 disabled:opacity-50" />
    </div>
  );
}

function CropEditor({ src, natural, crop, onCrop }) {
  const { t } = useI18n();
  const imgRef = useRef(null);
  const drag = useRef(null);
  const [dispW, setDispW] = useState(0);

  useEffect(() => {
    const el = imgRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setDispW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [src]);

  const scale = dispW && natural.w ? dispW / natural.w : 0;
  const toNatural = (e) => {
    const r = imgRef.current.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(natural.w, ((e.clientX - r.left) / r.width) * natural.w)),
      y: Math.max(0, Math.min(natural.h, ((e.clientY - r.top) / r.height) * natural.h)),
    };
  };

  return (
    <div
      className="relative inline-block max-w-full cursor-crosshair touch-none overflow-hidden rounded-lg ring-1 ring-line-strong select-none"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = toNatural(e);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const p = toNatural(e);
        const a = drag.current;
        onCrop({ x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), w: Math.abs(p.x - a.x), h: Math.abs(p.y - a.y) });
      }}
      onPointerUp={() => {
        drag.current = null;
        if (crop.w < 6 || crop.h < 6) onCrop({ x: 0, y: 0, w: natural.w, h: natural.h });
      }}
      aria-label={t('watchdog.fb_crop_hint')}
    >
      <img ref={imgRef} src={src} alt="" draggable={false} onLoad={(e) => setDispW(e.currentTarget.clientWidth)} className="block max-h-[340px] max-w-full" />
      {scale > 0 && (
        <div
          className="pointer-events-none absolute border-2 border-lime-400 shadow-[0_0_0_9999px_rgb(10_12_15/0.55)]"
          style={{ left: crop.x * scale, top: crop.y * scale, width: crop.w * scale, height: crop.h * scale }}
        />
      )}
    </div>
  );
}

/** Tabel debug sinyal per kandidat. */
function DebugDetails({ match }) {
  const { t } = useI18n();
  const d = match.debug;
  return (
    <details className="group rounded-lg bg-panel-2 ring-1 ring-line-soft">
      <summary className="flex items-center gap-1.5 px-3 py-2 text-xs text-ink-3 hover:text-ink">
        <Bug className="size-3.5" aria-hidden="true" />
        {t('watchdog.fb_debug')}
        <span className="ml-auto font-mono text-[10px] text-ink-4">raw {d.raw.toFixed(3)}</span>
      </summary>
      <div className="space-y-3 border-t border-line-soft px-3 py-3">
        <table className="w-full text-[11px]">
          <thead className="text-[10px] uppercase tracking-wider text-ink-4">
            <tr>
              <th className="py-1 text-left font-medium">{t('watchdog.fb_debug_signal')}</th>
              <th className="py-1 text-right font-medium">{t('watchdog.fb_debug_value')}</th>
              <th className="py-1 text-right font-medium">{t('watchdog.fb_debug_weight')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft font-mono tabular-nums">
            {Object.entries(match.weights).map(([k, w]) => (
              <tr key={k} className={match.signals[k] == null ? 'text-ink-4' : 'text-ink-2'}>
                <td className="py-1 font-sans">{t(`watchdog.sig_${k}`)}</td>
                <td className="py-1 text-right">{match.signals[k] == null ? '—' : `${Math.round(match.signals[k] * 100)}%`}</td>
                <td className="py-1 text-right text-ink-4">{Math.round(w * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-[11px] text-ink-3">
          {t('watchdog.fb_debug_blobs', { img: d.imgBlobs, cand: d.candBlobs || '—', paired: d.paired })}
        </p>
        {d.gate != null && <p className="text-[11px] text-ink-3">{t('watchdog.fb_debug_gate', { pct: Math.round(d.gate * 100) })}</p>}
        {d.lowRes && <p className="text-[11px] text-amber-200">{t('watchdog.fb_debug_lowres')}</p>}
        {d.perPair.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {d.perPair.map((p) => (
              <span
                key={`${p.i}-${p.j}`}
                title={`#${p.i + 1} ↔ #${p.j + 1}`}
                className={cx(
                  'rounded px-1.5 py-0.5 font-mono text-[10px] ring-1 ring-inset',
                  p.sim >= 0.8 ? 'bg-rose-500/10 text-rose-200 ring-rose-500/30' : p.sim >= 0.65 ? 'bg-amber-500/10 text-amber-200 ring-amber-500/30' : 'bg-steel text-ink-3 ring-line-strong',
                )}
              >
                {p.ch ?? `#${p.j + 1}`} {Math.round(p.sim * 100)}
              </span>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

export default function ImageCheckPanel() {
  const { t } = useI18n();
  const toast = useToast();
  const [image, setImage] = useState(null); // { url, el, w, h, name, sample? }
  const [crop, setCrop] = useState(null);
  const [opts, setOpts] = useState({ ...PREPROCESS_DEFAULTS });
  const [text, setText] = useState('');
  const [pre, setPre] = useState(null); // hasil praproses + blob + skala crop
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(null);
  const [result, setResult] = useState(null);
  const [showFallback, setShowFallback] = useState(true);
  const grayRef = useRef(null);
  const binRef = useRef(null);
  const set = (patch) => setOpts((o) => ({ ...o, ...patch }));

  useEffect(() => () => image?.url?.startsWith('blob:') && URL.revokeObjectURL(image.url), [image]);

  function loadImage(url, name, { cropRect = null, sampleText = null, sample = null } = {}) {
    const el = new Image();
    el.onload = () => {
      setImage({ url, el, w: el.naturalWidth, h: el.naturalHeight, name, sample });
      setCrop(cropRect ?? { x: 0, y: 0, w: el.naturalWidth, h: el.naturalHeight });
      setOpts({ ...PREPROCESS_DEFAULTS });
      setText(sampleText ?? '');
      setResult(null);
    };
    el.onerror = () => {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      toast(t('watchdog.fb_bad_ext'), 'error');
    };
    el.src = url;
  }

  function onFile(file) {
    const ext = `.${(file.name.split('.').pop() || '').toLowerCase()}`;
    if (!IMAGE_EXT.includes(ext) || !/^image\//.test(file.type || 'image/')) {
      toast(t('watchdog.fb_bad_ext'), 'error');
      return;
    }
    loadImage(URL.createObjectURL(file), file.name);
  }

  async function loadSample(s) {
    setSampleBusy(s.id);
    try {
      const entries = await ensureCatalogIndex();
      const withFile = entries.find((e) => e.hasFontFile);
      const cssFont = withFile?.cssFont ?? 'Georgia, "DejaVu Serif", serif';
      const img = makeSampleImage(s.id, cssFont, s.text);
      loadImage(img.dataUrl, `sample-${s.id}.png`, {
        cropRect: img.crop,
        sampleText: s.text,
        sample: withFile ? { code: withFile.tracking_code, name: withFile.name, fromCatalog: true } : { fromCatalog: false },
      });
    } finally {
      setSampleBusy(null);
    }
  }

  function reset() {
    setImage(null);
    setCrop(null);
    setPre(null);
    setResult(null);
  }

  const resetCrop = () => image && setCrop({ x: 0, y: 0, w: image.w, h: image.h });

  function autoCrop() {
    if (!pre || !crop) return;
    const box = maskInkBox(pre.mask, pre.w, pre.h);
    if (!box) return;
    const pad = Math.max(4, Math.round((box.y1 - box.y0 + 1) * 0.12));
    const x0 = crop.x + Math.max(0, box.x0 - pad) / pre.scale;
    const y0 = crop.y + Math.max(0, box.y0 - pad) / pre.scale;
    const x1 = crop.x + Math.min(pre.w, box.x1 + 1 + pad) / pre.scale;
    const y1 = crop.y + Math.min(pre.h, box.y1 + 1 + pad) / pre.scale;
    setCrop({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }

  // Live preview: praproses ulang saat crop / pengaturan berubah (diredam per frame).
  useEffect(() => {
    if (!image || !crop || crop.w < 2 || crop.h < 2) return;
    const id = requestAnimationFrame(() => {
      const { canvas, scale } = cropCanvas(image.el, crop);
      const p = preprocessImage(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height), opts);
      const blobs = segmentBlobs(p.mask, p.w, p.h);
      setPre({ ...p, scale, blobs });
      const paint = (cv, fn) => {
        if (!cv) return;
        cv.width = p.w;
        cv.height = p.h;
        const ctx = cv.getContext('2d');
        const out = ctx.createImageData(p.w, p.h);
        for (let i = 0; i < p.mask.length; i++) {
          const [r, g, b] = fn(i);
          out.data[i * 4] = r;
          out.data[i * 4 + 1] = g;
          out.data[i * 4 + 2] = b;
          out.data[i * 4 + 3] = 255;
        }
        ctx.putImageData(out, 0, 0);
        return ctx;
      };
      paint(grayRef.current, (i) => [p.lum[i], p.lum[i], p.lum[i]]);
      // Biner: tinta = hitam di atas putih (selalu sama, apa pun polaritas aslinya).
      const bctx = paint(binRef.current, (i) => (p.mask[i] ? [12, 14, 18] : [250, 250, 248]));
      if (bctx) {
        bctx.lineWidth = Math.max(1, Math.round(p.h / 120));
        for (const b of blobs) {
          bctx.strokeStyle = b.wide ? 'rgb(245 158 11)' : 'rgb(132 204 22)';
          bctx.strokeRect(b.box.x0 - 0.5, b.box.y0 - 0.5, b.box.x1 - b.box.x0 + 2, b.box.y1 - b.box.y0 + 2);
        }
      }
    });
    return () => cancelAnimationFrame(id);
  }, [image, crop, opts]);

  async function analyze() {
    if (!pre || pre.quality === 'BAD') {
      toast(t('watchdog.fb_no_ink'), 'error');
      return;
    }
    setBusy(true);
    try {
      const { matches, imgBlobs, srcInkHeight, lowRes } = await analyzeImageAgainstCatalog(pre, text);
      if (!matches.length && !imgBlobs.length) {
        toast(t('watchdog.fb_no_ink'), 'error');
        return;
      }
      const cropUrl = cropCanvas(image.el, crop).canvas.toDataURL('image/png');
      setResult({ matches, cropUrl, polarity: pre.polarity, hasText: Boolean(text.trim()), blobs: imgBlobs.length, lowRes, srcInkHeight });
    } finally {
      setBusy(false);
    }
  }

  if (!image) {
    return (
      <div className="space-y-4">
        <Dropzone accept={IMAGE_EXT.join(',')} onFile={onFile} icon={ImageUp} title={t('watchdog.fb_drop')} hint={t('watchdog.fb_drop_hint')} />
        <QuickSamples onPick={loadSample} busy={sampleBusy} />
        <p className="flex items-center gap-1.5 text-xs text-ink-4">
          <Lock className="size-3.5" aria-hidden="true" />
          {t('watchdog.local_only_image')}
        </p>
      </div>
    );
  }

  const lightText = (result?.polarity ?? pre?.polarity) === 'light';
  const visible = result ? result.matches.filter((m) => showFallback || m.hasFontFile) : [];
  const fallbackCount = result ? result.matches.filter((m) => !m.hasFontFile).length : 0;
  const issueTone = pre?.quality === 'OK' ? 'text-emerald-300' : pre?.quality === 'WARN' ? 'text-amber-200' : 'text-rose-300';

  return (
    <div className="space-y-6">
      {image.sample && (
        <div className={cx('flex gap-2 rounded-xl px-4 py-2.5 text-xs ring-1 ring-inset', image.sample.fromCatalog ? 'bg-sky-500/5 text-sky-200 ring-sky-500/25' : 'bg-amber-500/5 text-amber-200 ring-amber-500/25')}>
          <FlaskConical className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{image.sample.fromCatalog ? t('watchdog.fb_sample_from', { code: image.sample.code, name: image.sample.name }) : t('watchdog.fb_sample_system')}</span>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Card
          title={t('watchdog.fb_area')}
          icon={Crosshair}
          actions={
            <Button size="sm" variant="ghost" onClick={reset}>
              <RotateCcw className="size-3.5" />
              {t('watchdog.fb_another')}
            </Button>
          }
        >
          <p className="mb-3 text-xs text-ink-3">{t('watchdog.fb_crop_hint')}</p>
          <div className="flex justify-center rounded-lg bg-forge p-3 ring-1 ring-line-soft">
            <CropEditor src={image.url} natural={{ w: image.w, h: image.h }} crop={crop} onCrop={setCrop} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={resetCrop}>
              <Undo2 className="size-3.5" />
              {t('watchdog.fb_reset_crop')}
            </Button>
            <Button size="sm" onClick={autoCrop} disabled={!pre || pre.quality === 'BAD'}>
              <Scan className="size-3.5" />
              {t('watchdog.fb_auto_crop')}
            </Button>
            <span className="ml-auto font-mono text-[11px] text-ink-4">
              {image.w}×{image.h}px · {t('watchdog.fb_crop_size', { w: Math.round(crop.w), h: Math.round(crop.h) })}
              {pre && pre.scale !== 1 && ` · ×${pre.scale.toFixed(2)}`}
            </span>
          </div>
        </Card>

        <Card
          title={t('watchdog.fb_settings')}
          icon={SlidersHorizontal}
          actions={
            <Button size="sm" variant="ghost" onClick={() => setOpts({ ...PREPROCESS_DEFAULTS })}>
              <Undo2 className="size-3.5" />
              {t('watchdog.fb_reset_settings')}
            </Button>
          }
        >
          <div className="space-y-4">
            <div>
              <p className="mb-1.5 text-xs font-medium text-ink-2">{t('watchdog.fb_polarity')}</p>
              <Segmented
                label={t('watchdog.fb_polarity')}
                value={opts.polarity}
                onChange={(polarity) => set({ polarity })}
                options={[
                  ['auto', t('watchdog.fb_pol_auto')],
                  ['dark', t('watchdog.fb_pol_dark')],
                  ['light', t('watchdog.fb_pol_light')],
                ]}
              />
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                {opts.polarity === 'auto' && pre ? (
                  <p className="text-[11px] text-ink-4">{t('watchdog.fb_pol_detected', { mode: pre.polarity === 'dark' ? t('watchdog.fb_pol_dark') : t('watchdog.fb_pol_light') })}</p>
                ) : (
                  <span />
                )}
                <label className="flex items-center gap-1.5 text-[11px] text-ink-3">
                  <input type="checkbox" checked={opts.invert} onChange={(e) => set({ invert: e.target.checked })} className="accent-lime-400" />
                  {t('watchdog.fb_invert')}
                </label>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
              <Slider id="wd-contrast" label={t('watchdog.fb_contrast')} value={opts.contrast} display={`${opts.contrast.toFixed(1)}×`} min={0.5} max={3} step={0.1} onChange={(contrast) => set({ contrast })} />
              <Slider id="wd-bright" label={t('watchdog.fb_brightness')} value={opts.brightness} display={opts.brightness > 0 ? `+${opts.brightness}` : opts.brightness} min={-100} max={100} onChange={(brightness) => set({ brightness })} />
              <Slider
                id="wd-thr"
                label={t('watchdog.fb_threshold')}
                value={opts.autoThreshold && pre ? pre.autoThreshold : opts.threshold}
                min={0}
                max={255}
                disabled={opts.autoThreshold}
                onChange={(threshold) => set({ threshold })}
                extra={
                  <label className="flex items-center gap-1.5 text-[11px] text-ink-3">
                    <input type="checkbox" checked={opts.autoThreshold} onChange={(e) => set({ autoThreshold: e.target.checked, threshold: pre?.autoThreshold ?? opts.threshold })} className="accent-lime-400" />
                    {t('watchdog.fb_threshold_auto')}
                  </label>
                }
              />
              <Slider id="wd-speck" label={t('watchdog.fb_despeckle')} value={opts.despeckle} display={`${opts.despeckle}px`} min={0} max={80} onChange={(despeckle) => set({ despeckle })} />
            </div>
            <div>
              <label htmlFor="wd-text" className="mb-1.5 block text-xs font-medium text-ink-2">
                {t('watchdog.fb_text')}
              </label>
              <input id="wd-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={80} placeholder={t('watchdog.fb_text_ph')} className="h-9 w-full rounded-lg border border-line-strong bg-field px-3 text-sm" />
              <p className="mt-1 text-[11px] text-ink-4">{t('watchdog.fb_text_hint')}</p>
            </div>
          </div>
        </Card>
      </div>

      <Card title={t('watchdog.fb_live')} icon={Eye}>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="min-w-0">
            <p className="mb-1.5 text-[10px] uppercase tracking-wider text-ink-4">{t('watchdog.fb_live_adjusted')}</p>
            <div className="flex h-40 items-center justify-center overflow-hidden rounded-lg bg-forge p-2 ring-1 ring-line-soft">
              <canvas ref={grayRef} className="max-h-full max-w-full" />
            </div>
          </div>
          <div className="min-w-0">
            <p className="mb-1.5 text-[10px] uppercase tracking-wider text-ink-4">{t('watchdog.fb_live_binary')}</p>
            <div className="flex h-40 items-center justify-center overflow-hidden rounded-lg bg-forge p-2 ring-1 ring-line-soft">
              <canvas ref={binRef} className="max-h-full max-w-full" />
            </div>
          </div>
        </div>
        {pre && (
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className={cx('flex items-center gap-1.5 text-xs font-medium', issueTone)}>
              {pre.quality === 'OK' ? <CircleCheck className="size-3.5" aria-hidden="true" /> : <TriangleAlert className="size-3.5" aria-hidden="true" />}
              {pre.quality === 'OK' ? t('watchdog.fb_quality_ok') : pre.issues.map((c) => t(`watchdog.fb_issue_${c}`)).join(' · ')}
            </span>
            <span className="font-mono text-[11px] text-ink-4">
              {t('watchdog.fb_live_stats', { ink: (pre.stats.inkRatio * 100).toFixed(1), comps: pre.stats.components, removed: pre.stats.removed, blobs: pre.blobs.length })}
            </span>
            <Button variant="accent" className="ml-auto" onClick={analyze} disabled={busy || pre.quality === 'BAD'}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <ScanSearch className="size-4" />}
              {busy ? t('watchdog.fb_running') : t('watchdog.fb_analyze')}
            </Button>
          </div>
        )}
        <p className="mt-2 text-[11px] text-ink-4">{t('watchdog.fb_live_legend')}</p>
      </Card>

      {result && (
        <Card
          title={t('watchdog.fb_ranking')}
          icon={ListOrdered}
          bodyClassName="p-0"
          actions={
            fallbackCount > 0 && (
              <label className="flex items-center gap-1.5 text-[11px] text-ink-3">
                <input type="checkbox" checked={showFallback} onChange={(e) => setShowFallback(e.target.checked)} className="accent-lime-400" />
                {t('watchdog.fb_show_fallback')}
              </label>
            )
          }
        >
          <div className="space-y-1.5 border-b border-line-soft bg-amber-500/5 px-4 py-2.5 text-xs text-amber-200">
            <p className="flex gap-2">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>
                {t('watchdog.fb_estimate_note')} {result.hasText ? t('watchdog.fb_text_used') : t('watchdog.fb_no_text_note')} {t('watchdog.fb_blobs', { n: result.blobs })}
              </span>
            </p>
            {result.lowRes && (
              <p className="flex gap-2">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>{t('watchdog.fb_lowres_note', { px: Math.round(result.srcInkHeight) })}</span>
              </p>
            )}
            {fallbackCount > 0 && (
              <p className="flex gap-2">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>{fallbackCount === result.matches.length ? t('watchdog.fb_fallback_all') : t('watchdog.fb_fallback_some', { n: fallbackCount, total: result.matches.length })}</span>
              </p>
            )}
          </div>
          {!visible.length ? (
            <div className="p-4">
              <Empty icon={ScanSearch} title={t('watchdog.no_candidates')} />
            </div>
          ) : (
            <ol className="divide-y divide-line-soft">
              {visible.slice(0, 8).map((m, i) => (
                <MatchRow key={m.entry.id} rank={i + 1} match={m}>
                  {!m.hasFontFile && (
                    <p className="flex gap-1.5 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-200 ring-1 ring-inset ring-amber-500/30">
                      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      {t('watchdog.fb_fallback_row', { category: m.entry.category })}
                    </p>
                  )}
                  <div className="grid grid-cols-3 gap-3">
                    <SubScore label={t('watchdog.grp_proportion')} value={m.groups.proportion} />
                    <SubScore label={t('watchdog.grp_shape')} value={m.groups.shape} />
                    <SubScore label={t('watchdog.grp_stroke')} value={m.groups.stroke} />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="min-w-0">
                      <p className="mb-1 text-[10px] uppercase tracking-wider text-ink-4">{t('watchdog.side_image')}</p>
                      <div className="flex h-16 items-center justify-center overflow-hidden rounded-lg bg-forge p-1.5 ring-1 ring-line-soft">
                        <img src={result.cropUrl} alt={t('watchdog.side_image')} className="max-h-full max-w-full object-contain" />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <p className={cx('mb-1 text-[10px] uppercase tracking-wider', m.hasFontFile ? 'text-ink-4' : 'text-amber-300')}>{m.hasFontFile ? t('watchdog.side_candidate') : t('watchdog.side_fallback')}</p>
                      <div
                        className={cx(
                          'flex h-16 items-center justify-center overflow-hidden rounded-lg px-3',
                          lightText ? 'bg-forge text-ink' : 'bg-paper text-forge',
                          m.hasFontFile ? 'ring-1 ring-line-soft' : 'opacity-70 outline-1 outline-offset-[-1px] outline-amber-400/60 outline-dashed',
                        )}
                      >
                        <span className="truncate text-3xl leading-none" style={{ fontFamily: m.entry.cssFont }}>
                          {m.sample}
                        </span>
                      </div>
                    </div>
                  </div>
                  <DebugDetails match={m} />
                </MatchRow>
              ))}
            </ol>
          )}
        </Card>
      )}
    </div>
  );
}

function QuickSamples({ onPick, busy }) {
  const { t } = useI18n();
  return (
    <Card title={t('watchdog.fb_samples')} icon={FlaskConical}>
      <p className="mb-3 text-xs text-ink-3">{t('watchdog.fb_samples_hint')}</p>
      <div className="grid gap-2 md:grid-cols-3">
        {SAMPLES.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => onPick(s)}
            disabled={Boolean(busy)}
            className="flex min-w-0 items-center gap-2 rounded-lg bg-steel px-3 py-2.5 text-left text-xs text-ink-2 ring-1 ring-inset ring-line-strong hover:bg-steel-2 hover:text-ink disabled:opacity-50"
          >
            {busy === s.id ? <Loader2 className="size-3.5 shrink-0 animate-spin" /> : <FlaskConical className="size-3.5 shrink-0 text-lime-400" aria-hidden="true" />}
            <span className="min-w-0">
              <span className="block font-medium">{t(s.label)}</span>
              <span className="block truncate font-mono text-[10px] text-ink-4">“{s.text}”</span>
            </span>
          </button>
        ))}
      </div>
    </Card>
  );
}
