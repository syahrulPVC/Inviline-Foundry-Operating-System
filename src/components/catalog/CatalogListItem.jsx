import { FileType2, Layers, TriangleAlert } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { categoryLabel } from '../../data/categories.js';
import { HealthBadge, StageBadge, cx } from '../ui.jsx';
import { failureCopy, useFontPreviewFace } from '../CatalogFontCard.jsx';

/**
 * Baris daftar font di samping Inspector. Nama font dirender dengan file aslinya (face yang sama
 * dengan kartu grid), atau font sistem selama memuat / bila file tidak ada atau gagal dimuat.
 * Tinggi baris tetap: nama dibatasi kotak h-7, jadi metrik font apa pun tidak menggeser daftar.
 */
export default function CatalogListItem({ font: f, active, health: h, onSelect }) {
  const { t } = useI18n();
  const { style, ref, status, reason, fontFamily } = useFontPreviewFace(f);
  const loading = status === 'idle' || status === 'loading';
  const failed = status === 'error';
  const fail = failed ? failureCopy(reason, t) : null;

  return (
    <button
      onClick={() => onSelect(f.id)}
      className={cx('relative w-full cursor-pointer px-4 py-3 text-left transition-colors duration-180', active ? 'bg-steel shadow-[inset_2px_0_0_var(--color-lime-400)]' : 'hover:bg-panel-2')}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold text-ink-3">{f.tracking_code}</span>
        <StageBadge status={f.stage_status} />
      </div>
      <p
        ref={ref}
        className="mt-1 flex h-7 items-center gap-1.5 overflow-hidden text-base text-ink"
        aria-busy={loading || undefined}
        data-preview={status}
        title={status === 'ready' ? style.file_name ?? style.name : undefined}
      >
        {/* py-3: `truncate` juga memotong vertikal — beri ruang untuk huruf tinggi & swash. */}
        <span className={cx('min-w-0 truncate py-3 transition-opacity duration-180', status === 'ready' ? 'font-normal' : 'font-semibold', loading && 'opacity-70')} style={{ fontFamily }}>
          {f.name}
        </span>
        {failed && (
          <span className="shrink-0 text-amber-300" title={fail.text}>
            <TriangleAlert className="size-3.5" aria-hidden="true" />
            <span className="sr-only">{fail.label}: {fail.text}</span>
          </span>
        )}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink-3">
        <span className="rounded bg-steel px-1.5 py-0.5 font-medium text-ink-2">{categoryLabel(f.category, t)}</span>
        <span className="flex items-center gap-0.5" title={(f.styles ?? []).map((s) => s.name).join(', ')}>
          <Layers className="size-3" /> {f.styles?.length ? t('catalog.styles_count', { count: f.styles.length }) : t('styles.empty_short')}
        </span>
        {f.current_version && <span>v{f.current_version}</span>}
        {f.has_binary && (
          <span className="flex items-center gap-0.5 text-emerald-400">
            <FileType2 className="size-3" /> {t('catalog.file')}
          </span>
        )}
      </div>
      {h.health !== 'NO_DATE' && (
        <div className="mt-1.5">
          <HealthBadge health={h.health} days={h.days_to_launch} />
        </div>
      )}
    </button>
  );
}
