import { useState } from 'react';
import { Sparkles, Pencil, RotateCcw, CheckCircle2 } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { useEntity } from '../hooks/useStore.js';
import { updateStyle, resetStyleToDetected } from '../services/catalogService.js';
import Dialog from './Dialog.jsx';
import StyleForm from './StyleForm.jsx';
import { Button, QcBadge, cx } from './ui.jsx';

/** Ringkasan hasil deteksi style setelah upload + override manual. */
export default function StyleReviewDialog({ results, onClose }) {
  const { t, tNote } = useI18n();
  const fonts = useEntity('fonts');
  const [editing, setEditing] = useState(null);
  if (!results?.length) return null;

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={
        <span className="flex items-center gap-2">
          <Sparkles className="size-4 text-lime-600" /> {t('review.title', { count: results.length })}
        </span>
      }
      footer={
        <Button variant="primary" onClick={onClose}>
          {t('review.done')}
        </Button>
      }
    >
      <p className="mb-4 text-xs text-zinc-500">{t('review.intro')}</p>
      <ul className="space-y-3">
        {results.map((r) => {
          const font = fonts.find((f) => f.id === r.font.id);
          const style = font?.styles.find((s) => s.id === r.style.id);
          if (!font || !style) return null;
          const d = style.detected ?? r.summary.style;
          const key = `${font.id}:${style.id}`;
          const styleWarnings = r.summary.notes.filter((n) => n.code.startsWith('STYLE_'));
          return (
            <li key={key} className="rounded-lg border border-zinc-200 p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono text-zinc-400">{r.release.file_name}</span>
                <QcBadge status={r.summary.status} />
                <span className="ml-auto flex gap-1">
                  {r.created.font && <span className="rounded bg-lime-100 px-1.5 py-0.5 text-[10px] font-semibold text-lime-800">{t('review.new_family')}</span>}
                  {r.created.style && <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">{t('review.new_style')}</span>}
                  {!r.created.style && <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600">{t('review.updated_style')}</span>}
                </span>
              </div>
              <p className="mt-2 text-sm">
                <span className="font-mono text-xs text-zinc-500">{font.tracking_code}</span> <span className="font-semibold">{font.name}</span> ·{' '}
                <span className="font-semibold text-lime-700">{style.name}</span>
                {style.source === 'MANUAL' && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">{t('style.manual')}</span>}
              </p>
              {d && (
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] sm:grid-cols-4">
                  <Detail k={t('style.detected_name')} v={d.name} />
                  <Detail k={t('style.classification')} v={d.classification} />
                  <Detail k={t('style.weight')} v={`${d.weight} · ${d.weight_name}`} />
                  <Detail k={t('style.width')} v={d.width} />
                  <Detail k={t('style.italic')} v={d.italic ? t('common.yes') : t('common.no')} />
                  <Detail k={t('style.tags')} v={d.decorations?.join(', ') || '—'} />
                  <Detail k={t('style.variable')} v={d.is_variable ? d.axes.map((a) => `${a.tag} ${a.min}–${a.max}`).join(', ') : t('common.no')} />
                  <Detail k={t('style.confidence')} v={t(`style.conf_${d.confidence}`)} tone={d.confidence === 'low' ? 'text-rose-600' : d.confidence === 'medium' ? 'text-amber-700' : 'text-emerald-700'} />
                </dl>
              )}
              {d?.custom && <p className="mt-1 text-[11px] text-violet-700">{t('style.custom_hint', { tokens: d.unknown_tokens.join(', ') })}</p>}
              {styleWarnings.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-[11px] text-amber-700">
                  {styleWarnings.map((n) => (
                    <li key={n.code}>⚠ {tNote(n)}</li>
                  ))}
                </ul>
              )}
              {editing === key ? (
                <div className="mt-3 rounded-md bg-zinc-50 p-3">
                  <StyleForm
                    initial={style}
                    submitLabel={t('review.save_override')}
                    onCancel={() => setEditing(null)}
                    onSubmit={(v) => {
                      updateStyle(font.id, style.id, v);
                      setEditing(null);
                    }}
                  />
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setEditing(key)}>
                    <Pencil className="size-3.5" /> {t('review.override')}
                  </Button>
                  {style.source === 'MANUAL' && style.detected && (
                    <Button size="sm" variant="ghost" onClick={() => resetStyleToDetected(font.id, style.id)}>
                      <RotateCcw className="size-3.5" /> {t('style.reset_detected')}
                    </Button>
                  )}
                  {style.source === 'AUTO' && (
                    <span className={cx('flex items-center gap-1 text-[11px] text-emerald-700')}>
                      <CheckCircle2 className="size-3.5" /> {t('review.using_auto')}
                    </span>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

function Detail({ k, v, tone }) {
  return (
    <div className="min-w-0">
      <dt className="text-zinc-400">{k}</dt>
      <dd className={cx('truncate font-medium', tone ?? 'text-zinc-800')} title={String(v ?? '')}>
        {v ?? '—'}
      </dd>
    </div>
  );
}
