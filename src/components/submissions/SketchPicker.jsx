import { useState } from 'react';
import { useI18n } from '../../i18n/index.jsx';
import { detectSketch } from '../../services/sketchDetector.js';
import { extOf, FONT_EXT, labelOf, TIERS } from '../../services/sketchDefs.js';
import { xrayBuffer } from '../../services/xrayClient.js';
import FieldSelect from '../FieldSelect.jsx';
import { fieldCls } from './shared.jsx';

const ACCEPT = '.ai,.svg,.png,.txt';
const ACCEPT_FONTS = '.otf,.ttf,.woff2';
const isFont = (f) => FONT_EXT.includes(extOf(f.name));

async function checkFont(file) {
  try {
    const { summary, codepoints } = await xrayBuffer(await file.arrayBuffer(), file.name);
    return { name: file.name, family: summary.metadata.family, codepoints, foundry: summary.foundry };
  } catch (e) {
    return { name: file.name, error: e };
  }
}

/** Pilihan kategori, tier & file beserta hasil Sketch Detector. Tidak mengunggah apa pun. `withFonts`: file font ikut diperiksa (bukan ditolak). */
export function useSketchDetection(rules, initial, { withFonts = false } = {}) {
  const categories = [...new Set(rules.map((r) => r.category))];
  const first = categories.includes('display') ? 'display' : categories[0];
  const defaultTier = (c) => rules.find((r) => r.category === c && r.is_default_target)?.tier ?? 'standard';
  const [category, setCategory] = useState(initial?.category ?? first);
  const [tier, setTier] = useState(initial?.target_tier ?? defaultTier(first));
  const [picked, setPicked] = useState([]);
  const [result, setResult] = useState(null);
  const [fonts, setFonts] = useState([]); // { name, family, codepoints, foundry } | { name, error }
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState(null); // { done, total, phase }

  const detect = async (all, nextCategory, nextTier) => {
    const files = withFonts ? all.filter((f) => !isFont(f)) : all;
    setResult(null);
    setError(null);
    if (!files.length) return;
    setProgress({ done: 0, total: 0 });
    try {
      setResult(await detectSketch(files, { rules, category: nextCategory, targetTier: nextTier, onProgress: (done, total, phase) => setProgress({ done, total, phase }) }));
    } catch (e) {
      setError(e);
    }
    setProgress(null);
  };
  return {
    categories, category, tier, result, fonts, error, progress, withFonts,
    pickCategory: (c) => {
      setCategory(c);
      setTier(defaultTier(c));
      detect(picked, c, defaultTier(c));
    },
    pickTier: (x) => {
      setTier(x);
      detect(picked, category, x);
    },
    pickFiles: async (files) => {
      setPicked(files);
      setFonts([]);
      const own = withFonts ? files.filter(isFont) : [];
      if (own.length) {
        setProgress({ done: 0, total: own.length });
        setFonts(await Promise.all(own.map(checkFont)));
        setProgress(null);
      }
      await detect(files, category, tier);
    },
  };
}

export function SketchFields({ sketch, disabled }) {
  const { t } = useI18n();
  const { categories, category, tier } = sketch;
  return (
    <>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FieldSelect
          label={t('guidelines.category')}
          value={category}
          disabled={disabled}
          onChange={sketch.pickCategory}
          options={categories.map((c) => ({ value: c, label: labelOf(c) }))}
        />
        <FieldSelect
          label={t('submissions.target_tier')}
          value={tier}
          disabled={disabled}
          onChange={sketch.pickTier}
          options={TIERS.map((x) => ({ value: x, label: t(`guidelines.tier_${x}`) }))}
        />
      </div>
      <label className="block text-xs font-medium text-ink-2">
        {t(sketch.withFonts ? 'reader.files' : 'submissions.files')}
        <input
          type="file"
          multiple
          accept={sketch.withFonts ? `${ACCEPT},${ACCEPT_FONTS}` : ACCEPT}
          disabled={disabled}
          onChange={(e) => sketch.pickFiles([...e.target.files])}
          className={`${fieldCls} mt-1.5 cursor-pointer file:mr-3 file:rounded-md file:border-0 file:bg-steel file:px-2.5 file:py-1 file:text-xs file:text-ink`}
        />
      </label>
      <div className="space-y-1 text-[12.5px] leading-relaxed text-ink-3">
        <p>{t('submissions.files_hint')}</p>
        <p>{t('submissions.names_hint')}</p>
        {sketch.withFonts && <p>{t('reader.fonts_hint')}</p>}
      </div>
    </>
  );
}
