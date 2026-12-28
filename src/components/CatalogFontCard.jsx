import { Check, TriangleAlert } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { categoryLabel } from '../data/categories.js';
import { UI_FALLBACK_FONT, useCatalogFontFace } from '../hooks/useCatalogFontFace.js';
import { catalogFontUrl } from '../lib/fontBinary.js';
import { StageBadge, cx } from './ui.jsx';
import QuickJump from './QuickJump.jsx';

/** Style yang mewakili font di thumbnail: Regular (400, tegak) bila punya file, lalu style tegak terdekat ke 400. */
export function previewStyle(font) {
  const withFile = (font.styles ?? []).filter((s) => s.binary_key);
  if (!withFile.length) return null;
  const score = (s) => (s.italic ? 1000 : 0) + Math.abs((Number(s.weight) || 400) - 400);
  return withFile.reduce((best, s) => (score(s) < score(best) ? s : best));
}

/**
 * Face preview untuk satu font katalog. Kartu grid dan baris daftar samping memakai parameter
 * yang sama, jadi berbagi satu entri cache (file dimuat sekali saja).
 */
export function useFontPreviewFace(font) {
  const style = previewStyle(font);
  const face = useCatalogFontFace({
    familyName: font.family_name || font.name,
    url: catalogFontUrl(style),
    code: font.tracking_code,
    fontId: font.id,
    text: font.name,
  });
  return { style, ...face };
}

/** Label badge & penjelasan per alasan kegagalan (kode sama dengan registry). */
export function failureCopy(reason, t) {
  switch (reason) {
    case 'OTS':
      return { label: t('catalog.thumb_fallback'), text: t('catalog.thumb_fail_ots') };
    case 'MISSING':
    case 'INVALID_KEY':
      return { label: t('catalog.thumb_missing'), text: t('catalog.thumb_fail_missing') };
    case 'EMPTY_FILE':
    case 'NOT_A_FONT':
      return { label: t('catalog.thumb_corrupt'), text: t('catalog.thumb_fail_corrupt') };
    case 'BLANK_GLYPHS':
      return { label: t('catalog.thumb_blank'), text: t('catalog.thumb_fail_blank') };
    case 'TIMEOUT':
      return { label: t('catalog.thumb_system'), text: t('catalog.thumb_fail_timeout') };
    default:
      return { label: t('catalog.thumb_system'), text: t('catalog.thumb_fail_other') };
  }
}

/** Kartu katalog (datar: tanpa tilt/spotlight per kartu, karena ada 134+): nama font dirender dengan file aslinya, atau font sistem bila file gagal dimuat. */
export default function CatalogFontCard({ font: f, onSelect, navigate, selected = null }) {
  const { t } = useI18n();
  const { style, ref, status, reason, fontFamily } = useFontPreviewFace(f);
  const loading = status === 'idle' || status === 'loading';
  const failed = status === 'error';
  const { label, text: failText } = failureCopy(reason, t);

  return (
    <div className={cx('catalog-card group min-w-0 overflow-hidden rounded-xl border bg-panel transition-[border-color] duration-180', selected ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-line-bright')}>
      {/* `selected` null = kartu biasa; true/false = mode pilih (isi massal). */}
      <button type="button" aria-pressed={selected ?? undefined} onClick={(e) => onSelect(f.id, e)} className="block w-full cursor-pointer text-left">
        <div
          ref={ref}
          className="relative flex h-32 items-center overflow-hidden border-b border-line-soft bg-forge px-5 text-4xl leading-tight text-ink"
          style={{ fontFamily }}
          aria-busy={loading || undefined}
          data-preview={status}
          title={status === 'ready' ? style.file_name ?? style.name : undefined}
        >
          {selected !== null && (
            <span className={cx('absolute top-2 left-2 z-1 grid size-5 place-items-center rounded border', selected ? 'border-ink bg-ink text-forge' : 'border-line-control bg-forge')} aria-hidden="true">
              {selected && <Check className="size-3.5" strokeWidth={3} />}
            </span>
          )}
          {/* py-10: `truncate` memotong secara vertikal juga — beri ruang untuk huruf tinggi & swash. */}
          <span className={cx('truncate py-10 transition-opacity duration-180', loading && 'opacity-70')}>{f.name}</span>
          {loading && (
            <span className="absolute top-2 right-3 text-[10px] font-medium tracking-wide text-ink-4 uppercase" style={{ fontFamily: UI_FALLBACK_FONT }}>
              {t('catalog.thumb_loading')}
            </span>
          )}
          {failed && (
            <span
              className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] leading-normal font-medium text-amber-200 ring-1 ring-amber-500/30 ring-inset"
              title={failText}
            >
              <TriangleAlert className="size-3" aria-hidden="true" /> {label}
              <span className="sr-only">: {failText}</span>
            </span>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
          <div className="min-w-0">
            <p className="truncate font-mono text-[11px] text-ink-3">
              {f.tracking_code} · {categoryLabel(f.category, t)} · {f.styles?.length ? t('catalog.styles_count', { count: f.styles.length }) : t('styles.empty_short')}
            </p>
            <p className="truncate text-sm font-semibold">{f.name}</p>
          </div>
          <StageBadge status={f.stage_status} />
        </div>
      </button>
      {selected === null && <QuickJump font={f} navigate={navigate} compact className="border-t border-line-soft px-4 py-2" />}
    </div>
  );
}
