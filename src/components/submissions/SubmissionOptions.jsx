import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Pencil, ScanLine, Trash2, Upload } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { useAccess } from '../../hooks/useAuth.js';
import { useAsync } from '../../hooks/useAsync.js';
import { deleteSubmission, editSubmission, listGuidelines } from '../../services/submissionService.js';
import { canEditSubmission, DESIGNER_EDITABLE, labelOf, TIERS } from '../../services/sketchDefs.js';
import Dialog from '../Dialog.jsx';
import { useToast } from '../Toaster.jsx';
import { Button, cx } from '../ui.jsx';
import { AsyncBody, fieldCls, useSubmissionError } from './shared.jsx';

/** Menu Opsi satu setoran. `onNewVersion` hanya diisi di halaman designer. */
export function SubmissionOptions({ submission: s, onChanged, onDeleted = onChanged, onNewVersion }) {
  const { t } = useI18n();
  const { canReview } = useAccess();
  const toast = useToast();
  const errorText = useSubmissionError();
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(null); // 'edit' | 'delete'
  const [busy, setBusy] = useState(null); // 'redetect' | 'delete'
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
    };
  }, [open]);
  if (!canEditSubmission(s.status, canReview)) return null;

  const run = async (kind, fn) => {
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      toast(errorText(e), 'error');
      if (e.code === 'CONFLICT') onChanged();
    }
    setBusy(null);
  };
  const redetect = () =>
    run('redetect', async () => {
      await editSubmission(s, { category: s.category, target_tier: s.target_tier }, { redetect: true });
      toast(t('submissions.redetected', { name: s.font_name }), 'success');
      onChanged();
    });
  const remove = () =>
    run('delete', async () => {
      const { leftover } = await deleteSubmission(s);
      toast(leftover ? t('submissions.deleted_leftover', { name: s.font_name, count: leftover }) : t('submissions.deleted', { name: s.font_name }), leftover ? 'error' : 'success');
      setDialog(null);
      onDeleted();
    });

  const items = [
    { icon: Pencil, label: t('submissions.edit'), act: () => setDialog('edit') },
    { icon: ScanLine, label: t('submissions.redetect'), act: redetect },
    onNewVersion && DESIGNER_EDITABLE.includes(s.status) && { icon: Upload, label: t('submissions.new_version'), act: onNewVersion },
    { icon: Trash2, label: t('submissions.delete'), act: () => setDialog('delete'), danger: true },
  ].filter(Boolean);

  return (
    <div ref={ref} className="relative ml-auto">
      <Button size="sm" aria-haspopup="menu" aria-expanded={open} disabled={!!busy} onClick={() => setOpen((o) => !o)}>
        {busy === 'redetect' ? t('submissions.redetecting') : t('submissions.options')} <ChevronDown className="size-3.5" aria-hidden="true" />
      </Button>
      {open && (
        <div role="menu" className="metal-panel absolute top-full right-0 z-30 mt-1 w-52 rounded-lg bg-forge p-1 ring-1 ring-line-strong">
          {items.map(({ icon: Icon, label, act, danger }) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                act();
              }}
              className={cx('flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-left text-[13px] transition-colors duration-180', danger ? 'text-rose-300 hover:bg-rose-500/15' : 'text-ink-2 hover:bg-steel hover:text-ink')}
            >
              <Icon className="size-3.5 shrink-0" aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      )}
      {dialog === 'edit' && (
        <EditDialog
          submission={s}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            onChanged();
          }}
        />
      )}
      <Dialog
        open={dialog === 'delete'}
        onClose={() => !busy && setDialog(null)}
        title={t('submissions.delete_title', { name: s.font_name })}
        tone="danger"
        size="sm"
        footer={
          <>
            <Button variant="ghost" disabled={!!busy} onClick={() => setDialog(null)}>{t('common.cancel')}</Button>
            <Button variant="danger" disabled={!!busy} onClick={remove}>{t(busy ? 'submissions.deleting' : 'submissions.delete')}</Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">{t('submissions.delete_body', { code: s.submission_code, count: s.version_no })}</p>
      </Dialog>
    </div>
  );
}

function EditDialog({ submission: s, onClose, onSaved }) {
  const { t } = useI18n();
  const toast = useToast();
  const errorText = useSubmissionError();
  const rules = useAsync(listGuidelines);
  const [form, setForm] = useState({ font_name: s.font_name, category: s.category, target_tier: s.target_tier });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const rejudge = form.category !== s.category || form.target_tier !== s.target_tier;
  const save = async (e) => {
    e.preventDefault();
    if (busy || !form.font_name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await editSubmission(s, { ...form, font_name: form.font_name.trim() });
      toast(t('submissions.saved'), 'success');
      onSaved();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={() => !busy && onClose()} title={t('submissions.edit')} size="sm">
      <AsyncBody state={rules} empty={null}>
        <form onSubmit={save} className="space-y-4">
          <label className="block text-xs font-medium text-ink-2">
            {t('submissions.font_name')}
            <input className={`${fieldCls} mt-1.5`} value={form.font_name} onChange={set('font_name')} maxLength={120} required disabled={busy} />
          </label>
          <label className="block text-xs font-medium text-ink-2">
            {t('guidelines.category')}
            <select className={`${fieldCls} mt-1.5 cursor-pointer`} value={form.category} onChange={set('category')} disabled={busy}>
              {[...new Set((rules.data ?? []).map((r) => r.category))].map((c) => <option key={c} value={c}>{labelOf(c)}</option>)}
            </select>
          </label>
          <label className="block text-xs font-medium text-ink-2">
            {t('submissions.target_tier')}
            <select className={`${fieldCls} mt-1.5 cursor-pointer`} value={form.target_tier} onChange={set('target_tier')} disabled={busy}>
              {TIERS.map((x) => <option key={x} value={x}>{t(`guidelines.tier_${x}`)}</option>)}
            </select>
          </label>
          {rejudge && <p className="text-[12.5px] text-ink-3">{t('submissions.edit_rejudge')}</p>}
          {error && <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-[13px] text-rose-200 ring-1 ring-rose-500/30">{errorText(error)}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" variant="accent" disabled={busy || !form.font_name.trim()}>{busy && rejudge ? t('submissions.redetecting') : t('common.save')}</Button>
          </div>
        </form>
      </AsyncBody>
    </Dialog>
  );
}
