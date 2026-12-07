import { useState } from 'react';
import { Plus, Pencil, Trash2, RotateCcw, FileType2, Sparkles, Loader2 } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { useStyleRuntime } from '../../hooks/useStore.js';
import { addStyle, updateStyle, removeStyle, resetStyleToDetected } from '../../services/catalogService.js';
import { Card, Button, QcBadge, Empty, CATEGORY_FALLBACK, cx } from '../ui.jsx';
import StyleForm from '../StyleForm.jsx';
import UploadXrayButton from '../UploadXrayButton.jsx';

/**
 * Daftar style dalam family (ala MyFonts / Creative Market): pratinjau,
 * hasil deteksi vs override, tambah/edit/hapus style, lampirkan file.
 */
export default function StylesPanel({ font, style: active, setStyleId, setTab }) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const styles = font.styles ?? [];
  const [sample, setSample] = useState('Hamburgefonstiv 0123');

  return (
    <div className="space-y-4">
      <Card
        title={t('styles.title', { count: styles.length })}
        actions={
          <div className="flex items-center gap-2">
            <input value={sample} onChange={(e) => setSample(e.target.value)} className="h-8 w-56 rounded-md border border-zinc-300 px-2 text-xs" aria-label={t('styles.sample')} />
            <Button size="sm" onClick={() => setAdding((x) => !x)}>
              <Plus className="size-3.5" /> {t('styles.add')}
            </Button>
          </div>
        }
        bodyClassName="p-0"
      >
        {adding && (
          <div className="border-b border-zinc-100 bg-zinc-50 p-4">
            <StyleForm
              submitLabel={t('styles.add')}
              onCancel={() => setAdding(false)}
              onSubmit={(v) => {
                addStyle(font.id, v);
                setAdding(false);
              }}
            />
          </div>
        )}
        {styles.length === 0 && !adding ? (
          <div className="p-4">
            <Empty icon={Sparkles} title={t('styles.empty')}>
              {t('styles.empty_hint')}
            </Empty>
          </div>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {styles.map((s) => (
              <StyleRow
                key={s.id}
                font={font}
                style={s}
                sample={sample}
                active={active?.id === s.id}
                editing={editing === s.id}
                onEdit={() => setEditing(editing === s.id ? null : s.id)}
                onDone={() => setEditing(null)}
                onInspect={() => {
                  setStyleId(s.id);
                  setTab('specimen');
                }}
              />
            ))}
          </ul>
        )}
      </Card>
      <p className="text-[11px] text-zinc-400">{t('styles.footer')}</p>
    </div>
  );
}

function StyleRow({ font, style, sample, active, editing, onEdit, onDone, onInspect }) {
  const { t } = useI18n();
  const { runtime, loading } = useStyleRuntime(style);
  const d = style.detected;
  const family = runtime?.cssFamily ? `"${runtime.cssFamily}", ${CATEGORY_FALLBACK[font.category]}` : CATEGORY_FALLBACK[font.category];
  const css = runtime?.cssFamily ? {} : { fontWeight: style.weight, fontStyle: style.italic ? 'italic' : 'normal' };
  const differs = d && (d.name !== style.name || d.weight !== style.weight || d.italic !== style.italic || d.width !== style.width);

  return (
    <li className={cx('px-4 py-3', active && 'bg-lime-50/60')}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-44 shrink-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            {style.name}
            {style.source === 'MANUAL' ? (
              <span className="rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-800" title={t('style.manual_hint')}>
                {t('style.manual')}
              </span>
            ) : (
              <span className="rounded bg-lime-100 px-1 py-0.5 text-[9px] font-bold text-lime-800" title={t('style.auto_hint')}>
                {t('style.auto')}
              </span>
            )}
          </p>
          <p className="mt-0.5 font-mono text-[10px] text-zinc-500">
            {style.weight} · {style.width}
            {style.italic ? ` · ${t('style.italic')}` : ''}
            {style.is_variable ? ' · VF' : ''}
            {style.tags?.length ? ` · ${style.tags.join(', ')}` : ''}
          </p>
          <p className="mt-0.5 flex items-center gap-1 text-[10px] text-zinc-400">
            {style.file_name ? (
              <>
                <FileType2 className="size-3 text-emerald-600" /> <span className="truncate">{style.file_name}</span>
              </>
            ) : (
              t('styles.no_file')
            )}
          </p>
        </div>
        <button onClick={onInspect} className="min-w-0 flex-1 truncate text-left text-3xl leading-tight hover:opacity-70" style={{ fontFamily: family, ...css }} title={t('styles.inspect')}>
          {loading ? <Loader2 className="size-4 animate-spin text-zinc-400" /> : sample}
        </button>
        <div className="flex shrink-0 items-center gap-1">
          {style.xray_status && <QcBadge status={style.xray_status} />}
          <UploadXrayButton targetFontId={font.id} targetStyleId={style.id} size="sm" variant="ghost" label={style.file_name ? t('styles.replace_file') : t('styles.attach_file')} />
          <Button size="sm" variant="ghost" onClick={onEdit} title={t('common.edit')}>
            <Pencil className="size-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            title={t('common.delete')}
            onClick={() => window.confirm(t('styles.delete_confirm', { style: style.name, file: style.file_name ? t('styles.delete_confirm_file') : '' })) && removeStyle(font.id, style.id)}
          >
            <Trash2 className="size-3.5 text-rose-600" />
          </Button>
        </div>
      </div>
      {differs && !editing && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
          {t('styles.detected_was', { name: d.name, weight: d.weight, width: d.width, italic: d.italic ? t('style.italic') : t('style.upright') })}
          <button onClick={() => resetStyleToDetected(font.id, style.id)} className="flex items-center gap-1 text-zinc-700 underline-offset-2 hover:underline">
            <RotateCcw className="size-3" /> {t('style.reset_detected')}
          </button>
        </p>
      )}
      {editing && (
        <div className="mt-3 rounded-md border border-zinc-200 bg-white p-3">
          <StyleForm
            initial={style}
            onCancel={onDone}
            onSubmit={(v) => {
              updateStyle(font.id, style.id, v);
              onDone();
            }}
          />
          {d && (
            <p className="mt-2 text-[11px] text-zinc-400">
              {t('styles.detection_sources')}: {[d.sources?.weight, d.sources?.width, ...(d.sources?.italic ?? [])].filter(Boolean).join(' · ') || '—'}
            </p>
          )}
        </div>
      )}
    </li>
  );
}
