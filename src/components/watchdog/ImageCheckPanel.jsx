import { useEffect, useRef, useState } from 'react';
import { ImageUp, Loader2, RotateCcw, ScanSearch, Crosshair, SlidersHorizontal, TriangleAlert, ListOrdered, Lock } from 'lucide-react';
import { Card, Button, Empty, cx } from '../ui.jsx';
import { useToast } from '../Toaster.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { analyzeImageAgainstCatalog, binarize, profileFromMask, segmentBlobs, DEFAULT_IMAGE_SAMPLE } from '../../services/fontWatchdog.js';
import { Dropzone, SubScore } from './shared.jsx';
import { MatchRow } from './FontForensicsPanel.jsx';

const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp'];
const MAX_W = 1600;
const MAX_H = 600;

/** Ambil area crop (koordinat piksel asli) → canvas yang sudah diperkecil bila perlu. */
function cropCanvas(img, crop) {
  const s = Math.min(1, MAX_W / crop.w, MAX_H / crop.h);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(crop.w * s));
  c.height = Math.max(1, Math.round(crop.h * s));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, c.width, c.height);
  return c;
}

function PolarityPicker({ value, onChange }) {
  const { t } = useI18n();
  const opts = [
    ['auto', t('watchdog.fb_pol_auto')],
    ['dark', t('watchdog.fb_pol_dark')],
    ['light', t('watchdog.fb_pol_light')],
  ];
  return (
    <div className="grid gap-1 rounded-lg bg-field p-1 ring-1 ring-line" role="group" aria-label={t('watchdog.fb_polarity')}>
      {opts.map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => onChange(k)}
          className={cx('rounded-md px-2.5 py-1.5 text-left text-xs', value === k ? 'bg-chrome font-semibold text-forge' : 'text-ink-3 hover:bg-steel hover:text-ink')}
        >
          {label}
        </button>
      ))}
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
    const x = Math.max(0, Math.min(natural.w, ((e.clientX - r.left) / r.width) * natural.w));
    const y = Math.max(0, Math.min(natural.h, ((e.clientY - r.top) / r.height) * natural.h));
    return { x, y };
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
      <img ref={imgRef} src={src} alt="" draggable={false} onLoad={(e) => setDispW(e.currentTarget.clientWidth)} className="block max-h-[360px] max-w-full" />
      {scale > 0 && (
        <div
          className="pointer-events-none absolute border-2 border-lime-400 shadow-[0_0_0_9999px_rgb(10_12_15/0.55)]"
          style={{ left: crop.x * scale, top: crop.y * scale, width: crop.w * scale, height: crop.h * scale }}
        />
      )}
    </div>
  );
}

export default function ImageCheckPanel() {
  const { t } = useI18n();
  const toast = useToast();
  const [image, setImage] = useState(null); // { url, el, w, h, name }
  const [crop, setCrop] = useState(null);
  const [polarity, setPolarity] = useState('auto');
  const [autoThr, setAutoThr] = useState(true);
  const [thr, setThr] = useState(128);
  const [text, setText] = useState('');
  const [bin, setBin] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const previewRef = useRef(null);

  useEffect(() => () => image?.url && URL.revokeObjectURL(image.url), [image]);

  function onFile(file) {
    const ext = `.${(file.name.split('.').pop() || '').toLowerCase()}`;
    if (!IMAGE_EXT.includes(ext) || !/^image\//.test(file.type || 'image/')) {
      toast(t('watchdog.fb_bad_ext'), 'error');
      return;
    }
    const url = URL.createObjectURL(file);
    const el = new Image();
    el.onload = () => {
      setImage({ url, el, w: el.naturalWidth, h: el.naturalHeight, name: file.name });
      setCrop({ x: 0, y: 0, w: el.naturalWidth, h: el.naturalHeight });
      setResult(null);
    };
    el.onerror = () => {
      URL.revokeObjectURL(url);
      toast(t('watchdog.fb_bad_ext'), 'error');
    };
    el.src = url;
  }

  function reset() {
    setImage(null);
    setCrop(null);
    setBin(null);
    setResult(null);
  }

  // Binerisasi ulang saat crop / polaritas / ambang berubah (diredam per frame).
  useEffect(() => {
    if (!image || !crop || crop.w < 2 || crop.h < 2) return;
    const id = requestAnimationFrame(() => {
      const c = cropCanvas(image.el, crop);
      const data = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      const b = binarize(data, { threshold: autoThr ? null : thr, polarity });
      setBin(b);
      if (autoThr) setThr(b.autoThreshold);
      const pv = previewRef.current;
      if (pv) {
        pv.width = b.w;
        pv.height = b.h;
        const pctx = pv.getContext('2d');
        const out = pctx.createImageData(b.w, b.h);
        for (let i = 0; i < b.mask.length; i++) {
          const on = b.mask[i];
          out.data[i * 4] = on ? 230 : 16;
          out.data[i * 4 + 1] = on ? 234 : 19;
          out.data[i * 4 + 2] = on ? 238 : 23;
          out.data[i * 4 + 3] = 255;
        }
        pctx.putImageData(out, 0, 0);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [image, crop, polarity, autoThr, thr]);

  async function analyze() {
    if (!bin) return;
    const profile = profileFromMask(bin.mask, bin.w, bin.h);
    if (!profile) {
      toast(t('watchdog.fb_no_ink'), 'error');
      return;
    }
    setBusy(true);
    try {
      const blobs = segmentBlobs(bin.mask, bin.w, bin.h);
      const matches = await analyzeImageAgainstCatalog(profile, text, blobs);
      const cropUrl = cropCanvas(image.el, crop).toDataURL('image/png');
      setResult({ matches, cropUrl, polarity: bin.polarity, sample: text.trim() || DEFAULT_IMAGE_SAMPLE, hasText: Boolean(text.trim()), blobs: blobs.length });
    } finally {
      setBusy(false);
    }
  }

  if (!image) {
    return (
      <div className="space-y-4">
        <Dropzone accept={IMAGE_EXT.join(',')} onFile={onFile} icon={ImageUp} title={t('watchdog.fb_drop')} hint={t('watchdog.fb_drop_hint')} />
        <p className="flex items-center gap-1.5 text-xs text-ink-4">
          <Lock className="size-3.5" aria-hidden="true" />
          {t('watchdog.local_only_image')}
        </p>
      </div>
    );
  }

  const lightText = (result?.polarity ?? bin?.polarity) === 'light';

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Card
          title={t('watchdog.fb_area')}
          icon={Crosshair}
          actions={
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setCrop({ x: 0, y: 0, w: image.w, h: image.h })}>
                {t('watchdog.fb_reset_crop')}
              </Button>
              <Button size="sm" variant="ghost" onClick={reset}>
                <RotateCcw className="size-3.5" />
                {t('watchdog.fb_another')}
              </Button>
            </div>
          }
        >
          <p className="mb-3 text-xs text-ink-3">{t('watchdog.fb_crop_hint')}</p>
          <div className="flex justify-center rounded-lg bg-forge p-3 ring-1 ring-line-soft">
            <CropEditor src={image.url} natural={{ w: image.w, h: image.h }} crop={crop} onCrop={setCrop} />
          </div>
          <p className="mt-2 font-mono text-[11px] text-ink-4">
            {image.name} · {image.w}×{image.h}px · {t('watchdog.fb_crop_size', { w: Math.round(crop.w), h: Math.round(crop.h) })}
          </p>
        </Card>

        <Card title={t('watchdog.fb_settings')} icon={SlidersHorizontal}>
          <div className="space-y-4">
            <div>
              <p className="mb-1.5 text-xs font-medium text-ink-2">{t('watchdog.fb_polarity')}</p>
              <PolarityPicker value={polarity} onChange={setPolarity} />
              {polarity === 'auto' && bin && (
                <p className="mt-1 text-[11px] text-ink-4">{t('watchdog.fb_pol_detected', { mode: bin.polarity === 'dark' ? t('watchdog.fb_pol_dark') : t('watchdog.fb_pol_light') })}</p>
              )}
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label htmlFor="wd-thr" className="text-xs font-medium text-ink-2">
                  {t('watchdog.fb_threshold')} <span className="font-mono text-ink-4">{thr}</span>
                </label>
                <label className="flex items-center gap-1.5 text-[11px] text-ink-3">
                  <input type="checkbox" checked={autoThr} onChange={(e) => setAutoThr(e.target.checked)} className="accent-lime-400" />
                  {t('watchdog.fb_threshold_auto')}
                </label>
              </div>
              <input id="wd-thr" type="range" min={0} max={255} value={thr} disabled={autoThr} onChange={(e) => setThr(Number(e.target.value))} className="w-full accent-lime-400 disabled:opacity-50" />
            </div>
            <div>
              <label htmlFor="wd-text" className="mb-1.5 block text-xs font-medium text-ink-2">
                {t('watchdog.fb_text')}
              </label>
              <input
                id="wd-text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={80}
                placeholder={t('watchdog.fb_text_ph')}
                className="h-9 w-full rounded-lg border border-line-strong bg-field px-3 text-sm"
              />
              <p className="mt-1 text-[11px] text-ink-4">{t('watchdog.fb_text_hint')}</p>
            </div>
            <div>
              <p className="mb-1.5 text-xs font-medium text-ink-2">{t('watchdog.fb_binary_preview')}</p>
              <div className="checker flex max-h-32 items-center justify-center overflow-hidden rounded-lg p-2 ring-1 ring-line-soft">
                <canvas ref={previewRef} className="max-h-28 max-w-full" />
              </div>
            </div>
            <Button variant="accent" className="w-full" onClick={analyze} disabled={busy || !bin}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <ScanSearch className="size-4" />}
              {busy ? t('watchdog.fb_running') : t('watchdog.fb_analyze')}
            </Button>
          </div>
        </Card>
      </div>

      {result && (
        <Card title={t('watchdog.fb_ranking')} icon={ListOrdered} bodyClassName="p-0">
          <div className="flex gap-2 border-b border-line-soft bg-amber-500/5 px-4 py-2.5 text-xs text-amber-200">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {t('watchdog.fb_estimate_note')} {!result.hasText && t('watchdog.fb_no_text_note')} {t('watchdog.fb_blobs', { n: result.blobs })}
            </span>
          </div>
          {!result.matches.length ? (
            <div className="p-4">
              <Empty icon={ScanSearch} title={t('watchdog.no_candidates')} />
            </div>
          ) : (
            <ol className="divide-y divide-line-soft">
              {result.matches.slice(0, 8).map((m, i) => (
                <MatchRow key={m.entry.id} rank={i + 1} match={m}>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    <SubScore label={t('watchdog.sub_glyphs')} value={m.breakdown.glyphs} />
                    <SubScore label={t('watchdog.sub_rhythm')} value={m.breakdown.hproj} />
                    <SubScore label={t('watchdog.sub_aspect')} value={m.breakdown.aspect} />
                    <SubScore label={t('watchdog.sub_stroke')} value={m.breakdown.stroke} />
                    <SubScore label={t('watchdog.sub_density')} value={m.breakdown.density} />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="min-w-0">
                      <p className="mb-1 text-[10px] uppercase tracking-wider text-ink-4">{t('watchdog.side_image')}</p>
                      <div className="flex h-16 items-center justify-center overflow-hidden rounded-lg bg-forge p-1.5 ring-1 ring-line-soft">
                        <img src={result.cropUrl} alt={t('watchdog.side_image')} className="max-h-full max-w-full object-contain" />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <p className="mb-1 text-[10px] uppercase tracking-wider text-ink-4">{t('watchdog.side_candidate')}</p>
                      <div className={cx('flex h-16 items-center justify-center overflow-hidden rounded-lg px-3 ring-1 ring-line-soft', lightText ? 'bg-forge text-ink' : 'bg-paper text-forge')}>
                        <span className="truncate text-3xl leading-none" style={{ fontFamily: m.entry.cssFont }}>
                          {result.sample}
                        </span>
                      </div>
                    </div>
                  </div>
                </MatchRow>
              ))}
            </ol>
          )}
        </Card>
      )}
    </div>
  );
}
