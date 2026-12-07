import { useState } from 'react';
import { PencilLine, ScanLine } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { STAGE_STATUS, STYLE_CATEGORIES } from '../../data/schema.js';
import { nextTrackingCode } from '../../services/storageService.js';
import { createFont, makeStyle } from '../../services/catalogService.js';
import Dialog, { Field, inputCls } from '../Dialog.jsx';
import { Button, cx } from '../ui.jsx';
import UploadXrayButton from '../UploadXrayButton.jsx';

/** Tambah font: entri manual atau dari hasil upload & audit. */
export default function AddFontDialog({ open, onClose, onCreated }) {
  const { t, tError } = useI18n();
  const [mode, setMode] = useState('manual');
  const [v, setV] = useState(null);
  const [error, setError] = useState(null);

  const fresh = () => ({
    tracking_code: nextTrackingCode(),
    name: '',
    category: 'Display',
    stage_status: 'DRAFT',
    designer: '',
    mood_tags: '',
    description: '',
    styles: 'Regular',
  });
  const val = v ?? fresh();
  const set = (patch) => setV({ ...val, ...patch });

  function close() {
    setV(null);
    setError(null);
    onClose();
  }

  function submit(e) {
    e.preventDefault();
    try {
      const styles = [...new Set(val.styles.split(',').map((x) => x.trim()).filter(Boolean))].map((name) => makeStyle({ name }));
      const font = createFont({
        ...val,
        mood_tags: val.mood_tags
          .split(',')
          .map((x) => x.trim().toLowerCase().replace(/^#/, ''))
          .filter(Boolean),
        styles,
      });
      close();
      onCreated?.(font);
    } catch (err) {
      setError(tError(err));
    }
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t('add.title')}
      footer={
        mode === 'manual' ? (
          <>
            <Button variant="ghost" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" type="submit" form="add-font-form">
              {t('add.submit')}
            </Button>
          </>
        ) : null
      }
    >
      <div className="mb-4 grid grid-cols-2 gap-2">
        {[
          ['manual', PencilLine, t('add.mode_manual'), t('add.mode_manual_hint')],
          ['upload', ScanLine, t('add.mode_upload'), t('add.mode_upload_hint')],
        ].map(([id, Icon, label, hint]) => (
          <button key={id} type="button" onClick={() => setMode(id)} className={cx('rounded-lg border p-3 text-left', mode === id ? 'border-zinc-900 bg-zinc-50' : 'border-zinc-200 hover:border-zinc-400')}>
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Icon className="size-4" /> {label}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">{hint}</p>
          </button>
        ))}
      </div>

      {mode === 'upload' ? (
        <div className="rounded-lg border-2 border-dashed border-zinc-200 bg-zinc-50 p-6 text-center">
          <p className="mb-3 text-xs text-zinc-500">{t('add.upload_explain')}</p>
          <UploadXrayButton onDone={(font) => onCreated?.(font)} onReviewClose={close} />
        </div>
      ) : (
        <form id="add-font-form" onSubmit={submit} className="grid grid-cols-2 gap-3">
          <Field label={t('field.tracking_code')} hint={t('field.tracking_code_hint')}>
            <input value={val.tracking_code} onChange={(e) => set({ tracking_code: e.target.value.toUpperCase() })} className={cx(inputCls, 'font-mono')} required />
          </Field>
          <Field label={t('field.name')}>
            <input value={val.name} onChange={(e) => set({ name: e.target.value })} className={inputCls} required autoFocus />
          </Field>
          <Field label={t('field.category')}>
            <select value={val.category} onChange={(e) => set({ category: e.target.value })} className={inputCls}>
              {STYLE_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label={t('field.stage')}>
            <select value={val.stage_status} onChange={(e) => set({ stage_status: e.target.value })} className={inputCls}>
              {STAGE_STATUS.map((s) => (
                <option key={s} value={s}>
                  {t(`stage.${s}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('field.designer')}>
            <input value={val.designer} onChange={(e) => set({ designer: e.target.value })} className={inputCls} />
          </Field>
          <Field label={t('field.mood_tags')} hint={t('field.comma_hint')}>
            <input value={val.mood_tags} onChange={(e) => set({ mood_tags: e.target.value })} placeholder="bold, retro" className={inputCls} />
          </Field>
          <Field label={t('field.styles')} hint={t('add.styles_hint')} className="col-span-2">
            <input value={val.styles} onChange={(e) => set({ styles: e.target.value })} placeholder="Regular, Italic, Bold, Bold Italic" className={inputCls} />
          </Field>
          <Field label={t('field.description')} className="col-span-2">
            <textarea value={val.description} onChange={(e) => set({ description: e.target.value })} rows={3} className={cx(inputCls, 'h-auto py-1.5')} />
          </Field>
          {error && <p className="col-span-2 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
        </form>
      )}
    </Dialog>
  );
}
