import { useEffect, useRef, useState } from 'react';
import { Save, Trash2, Undo2 } from 'lucide-react';
import { STAGE_STATUS } from '../../data/schema.js';
import { updateFont } from '../../services/catalogService.js';
import { useI18n } from '../../i18n/index.jsx';
import { useToast } from '../Toaster.jsx';
import { Card, Button, cx } from '../ui.jsx';
import { Field, inputCls } from '../Dialog.jsx';
import DeleteFontDialog from '../catalog/DeleteFontDialog.jsx';
import FontMaterialsCard from '../catalog/FontMaterialsCard.jsx';
import CategorySelect from '../CategorySelect.jsx';

const toForm = (f) => ({
  tracking_code: f.tracking_code,
  name: f.name,
  family_name: f.family_name ?? '',
  category: f.category,
  stage_status: f.stage_status,
  designer: f.designer ?? '',
  current_version: f.current_version ?? '',
  mood_tags: (f.mood_tags ?? []).join(', '),
  description: f.description ?? '',
});

/** Edit seluruh field font + zona berbahaya (hapus). */
export default function DetailsPanel({ font, navigate }) {
  const { t, tError, fmtDateTime } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState(() => toForm(font));
  const [error, setError] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const base = toForm(font);
  const baseKey = JSON.stringify(base);
  const dirty = JSON.stringify(form) !== baseKey;
  // Bila font berubah dari tempat lain (header, tab lain) dan form belum
  // disentuh, ikuti nilai terbaru agar simpan tidak menimpa perubahan itu.
  const prevBase = useRef(baseKey);
  useEffect(() => {
    if (prevBase.current === baseKey) return;
    setForm((f) => (JSON.stringify(f) === prevBase.current ? JSON.parse(baseKey) : f));
    prevBase.current = baseKey;
  }, [baseKey]);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  function save(e) {
    e.preventDefault();
    try {
      updateFont(font.id, {
        ...form,
        family_name: form.family_name.trim() || null,
        current_version: form.current_version.trim() || null,
        mood_tags: [
          ...new Set(
            form.mood_tags
              .split(',')
              .map((x) => x.trim().toLowerCase().replace(/^#/, ''))
              .filter(Boolean),
          ),
        ],
      });
      setError(null);
      toast(t('details.saved'), 'success');
    } catch (err) {
      setError(tError(err));
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
      <Card title={t('details.title')}>
        <form onSubmit={save} className="grid grid-cols-2 gap-3">
          <Field label={t('field.tracking_code')} hint={t('field.tracking_code_hint')}>
            <input value={form.tracking_code} onChange={(e) => set({ tracking_code: e.target.value.toUpperCase() })} className={cx(inputCls, 'font-mono')} required />
          </Field>
          <Field label={t('field.name')}>
            <input value={form.name} onChange={(e) => set({ name: e.target.value })} className={inputCls} required />
          </Field>
          <Field label={t('field.family_name')} hint={t('field.family_name_hint')}>
            <input value={form.family_name} onChange={(e) => set({ family_name: e.target.value })} className={inputCls} />
          </Field>
          <Field label={t('field.version')}>
            <input value={form.current_version} onChange={(e) => set({ current_version: e.target.value })} placeholder="1.000" className={cx(inputCls, 'font-mono')} />
          </Field>
          <Field label={t('field.category')}>
            <CategorySelect value={form.category} onChange={(category) => set({ category })} className={inputCls} />
          </Field>
          <Field label={t('field.stage')}>
            <select value={form.stage_status} onChange={(e) => set({ stage_status: e.target.value })} className={inputCls}>
              {STAGE_STATUS.map((s) => (
                <option key={s} value={s}>
                  {t(`stage.${s}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('field.designer')}>
            <input value={form.designer} onChange={(e) => set({ designer: e.target.value })} className={inputCls} />
          </Field>
          <Field label={t('field.mood_tags')} hint={t('field.comma_hint')}>
            <input value={form.mood_tags} onChange={(e) => set({ mood_tags: e.target.value })} className={inputCls} />
          </Field>
          <Field label={t('field.description')} className="col-span-2">
            <textarea value={form.description} onChange={(e) => set({ description: e.target.value })} rows={4} className={cx(inputCls, 'h-auto py-1.5')} />
          </Field>
          {error && <p className="col-span-2 rounded-md bg-rose-500/10 px-3 py-2 text-xs text-rose-300">{error}</p>}
          <div className="col-span-2 flex items-center justify-between gap-2">
            <p className="text-[11px] text-ink-4">{t('details.updated', { when: fmtDateTime(font.updated_at) })}</p>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                disabled={!dirty}
                onClick={() => {
                  setForm(base);
                  setError(null);
                }}
              >
                <Undo2 className="size-4" /> {t('common.discard')}
              </Button>
              <Button variant="primary" type="submit" disabled={!dirty}>
                <Save className="size-4" /> {t('common.save')}
              </Button>
            </div>
          </div>
        </form>
      </Card>

      <div className="space-y-4">
        <Card title={t('details.summary')}>
          <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-xs">
            <dt className="text-ink-3">{t('field.styles')}</dt>
            <dd className="font-medium">{(font.styles ?? []).map((s) => s.name).join(', ') || '—'}</dd>
            <dt className="text-ink-3">{t('details.files')}</dt>
            <dd className="font-medium">{(font.styles ?? []).filter((s) => s.binary_key).length}</dd>
            <dt className="text-ink-3">{t('details.channels_live')}</dt>
            <dd className="font-medium">
              {(font.channels ?? []).filter((c) => c.status === 'LIVE').length} / {(font.channels ?? []).length}
            </dd>
            <dt className="text-ink-3">{t('details.created')}</dt>
            <dd className="font-medium">{fmtDateTime(font.created_at)}</dd>
          </dl>
        </Card>
        <FontMaterialsCard font={font} navigate={navigate} />
        <Card title={t('details.danger')} className="border-rose-500/30">
          <p className="mb-3 text-xs text-ink-2">{t('details.danger_hint')}</p>
          <Button variant="danger" onClick={() => setDeleting(true)}>
            <Trash2 className="size-4" /> {t('details.delete')}
          </Button>
        </Card>
      </div>
      <DeleteFontDialog
        font={font}
        open={deleting}
        onClose={() => setDeleting(false)}
        onDeleted={() => {
          setDeleting(false);
          toast(t('delete.done', { code: font.tracking_code }), 'info');
          navigate('catalog');
        }}
      />
    </div>
  );
}
