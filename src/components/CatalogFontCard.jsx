import { TriangleAlert } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { categoryLabel } from '../data/categories.js';
import { CATALOG_FALLBACK, catalogFontUrl, useCatalogFontFace } from '../hooks/useCatalogFontFace.js';
import { StageBadge, cx } from './ui.jsx';
import QuickJump from './QuickJump.jsx';

/** Style yang mewakili font di thumbnail: Regular (400, tegak) bila punya file, lalu style tegak terdekat ke 400. */
function previewStyle(font) {
  const withFile = (font.styles ?? []).filter((s) => s.binary_key);
  if (!withFile.length) return null;
  const score = (s) => (s.italic ? 1000 : 0) + Math.abs((Number(s.weight) || 400) - 400);
  return withFile.reduce((best, s) => (score(s) < score(best) ? s : best));
}

/** Kartu katalog: nama font dirender dengan file aslinya, atau font sistem bila file gagal dimuat. */
export default function CatalogFontCard({ font: f, onSelect, navigate }) {
  const { t } = useI18n();
  const style = previewStyle(f);
  const { ref, status, reason, fontFamily } = useCatalogFontFace({
    familyName: f.family_name || f.name,
    url: catalogFontUrl(style),
    code: f.tracking_code,
    fontId: f.id,
  });
  const loading = status === 'idle' || status === 'loading';
  // File yang memang tidak ada di perangkat/cloud bukan kegagalan render: tercatat di registry, tanpa badge.
  const failed = status === 'error' && reason !== 'MISSING';
  const failText = reason === 'OTS' ? t('catalog.thumb_fail_ots') : reason === 'TIMEOUT' ? t('catalog.thumb_fail_timeout') : t('catalog.thumb_fail_other');

  return (
    <div className="group min-w-0 overflow-hidden rounded-xl border border-line bg-panel shadow-sm transition-[border-color,box-shadow] duration-180 hover:border-line-bright hover:shadow-md">
      <button type="button" onClick={() => onSelect(f.id)} className="block w-full cursor-pointer text-left">
        <div
          ref={ref}
          className="relative flex h-32 items-center overflow-hidden border-b border-line-soft bg-forge px-5 text-4xl leading-tight text-ink"
          style={{ fontFamily }}
          aria-busy={loading || undefined}
          data-preview={status}
          title={status === 'ready' ? style.file_name ?? style.name : undefined}
        >
          <span className={cx('truncate transition-opacity duration-180', loading && 'opacity-40')}>{f.name}</span>
          {loading && (
            <span className="absolute top-2 right-3 text-[10px] font-medium tracking-wide text-ink-4 uppercase" style={{ fontFamily: CATALOG_FALLBACK }}>
              {t('catalog.thumb_loading')}
            </span>
          )}
          {failed && (
            <span
              className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] leading-normal font-medium text-amber-200 ring-1 ring-amber-500/30 ring-inset"
              title={failText}
            >
              <TriangleAlert className="size-3" aria-hidden="true" /> {t('catalog.thumb_fallback')}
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
      <QuickJump font={f} navigate={navigate} compact className="border-t border-line-soft px-4 py-2" />
    </div>
  );
}
