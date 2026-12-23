import { useState } from 'react';
import { useI18n } from '../../i18n/index.jsx';
import { detectSketch } from '../../services/sketchDetector.js';
import { labelOf, TIERS } from '../../services/sketchDefs.js';
import { fieldCls } from './shared.jsx';

const ACCEPT = '.ai,.svg,.png,.txt';

/** Pilihan kategori, tier & file beserta hasil Sketch Detector. Tidak mengunggah apa pun. */
export function useSketchDetection(rules, initial) {
  const categories = [...new Set(rules.map((r) => r.category))];
  const defaultTier = (c) => rules.find((r) => r.category === c && r.is_default_target)?.tier ?? 'standard';
  const [category, setCategory] = useState(initial?.category ?? categories[0]);
  const [tier, setTier] = useState(initial?.target_tier ?? defaultTier(categories[0]));
  const [picked, setPicked] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState(null); // { done, total }

  const detect = async (files, nextCategory, nextTier) => {
    setResult(null);
    setError(null);
    if (!files.length) return;
    setProgress({ done: 0, total: 0 });
    try {
      setResult(await detectSketch(files, { rules, category: nextCategory, targetTier: nextTier, onProgress: (done, total) => setProgress({ done, total }) }));
    } catch (e) {
      setError(e);
    }
    setProgress(null);
  };
  return {
    categories, category, tier, result, error, progress,
    pickCategory: (c) => {
      setCategory(c);
      setTier(defaultTier(c));
      detect(picked, c, defaultTier(c));
    },
    pickTier: (x) => {
      setTier(x);
      detect(picked, category, x);
    },
    pickFiles: (files) => {
      setPicked(files);
      detect(files, category, tier);
    },
  };
}

export function SketchFields({ sketch, disabled }) {
  const { t } = useI18n();
  const { categories, category, tier } = sketch;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-xs font-medium text-ink-2">
          {t('guidelines.category')}
          <select
            className={`${fieldCls} mt-1.5 cursor-pointer`}
            value={category}
            disabled={disabled}
            onChange={(e) => sketch.pickCategory(e.target.value)}
          >
            {categories.map((c) => <option key={c} value={c}>{labelOf(c)}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-ink-2">
          {t('submissions.target_tier')}
          <select
            className={`${fieldCls} mt-1.5 cursor-pointer`}
            value={tier}
            disabled={disabled}
            onChange={(e) => sketch.pickTier(e.target.value)}
          >
            {TIERS.map((x) => <option key={x} value={x}>{t(`guidelines.tier_${x}`)}</option>)}
          </select>
        </label>
      </div>
      <label className="block text-xs font-medium text-ink-2">
        {t('submissions.files')}
        <input
          type="file"
          multiple
          accept={ACCEPT}
          disabled={disabled}
          onChange={(e) => sketch.pickFiles([...e.target.files])}
          className={`${fieldCls} mt-1.5 cursor-pointer file:mr-3 file:rounded-md file:border-0 file:bg-steel file:px-2.5 file:py-1 file:text-xs file:text-ink`}
        />
      </label>
      <div className="space-y-1 text-[12.5px] leading-relaxed text-ink-3">
        <p>{t('submissions.files_hint')}</p>
        <p>{t('submissions.names_hint')}</p>
      </div>
    </>
  );
}
