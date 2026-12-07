import { useState } from 'react';
import { Trash2, AlertTriangle } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { deleteFont, deletionImpact } from '../../services/catalogService.js';
import Dialog from '../Dialog.jsx';
import { Button, cx } from '../ui.jsx';

/** Hapus font dengan konfirmasi aman: ketik ulang kode tracking. */
export default function DeleteFontDialog({ font, open, onClose, onDeleted }) {
  const { t } = useI18n();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open || !font) return null;
  const impact = deletionImpact(font.id);
  const match = typed.trim().toUpperCase() === font.tracking_code;

  async function confirm() {
    if (!match) return;
    setBusy(true);
    await deleteFont(font.id);
    setBusy(false);
    setTyped('');
    onDeleted?.();
  }

  return (
    <Dialog
      open
      tone="danger"
      size="sm"
      onClose={() => {
        setTyped('');
        onClose();
      }}
      title={
        <span className="flex items-center gap-2">
          <AlertTriangle className="size-4" /> {t('delete.title', { name: font.name })}
        </span>
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" disabled={!match || busy} onClick={confirm} className={cx(match && 'bg-rose-600 text-white ring-rose-600 hover:bg-rose-700')}>
            <Trash2 className="size-4" /> {t('delete.confirm')}
          </Button>
        </>
      }
    >
      <p className="text-sm text-zinc-700">{t('delete.intro')}</p>
      <ul className="mt-3 space-y-1 text-xs text-zinc-600">
        <li>• {t('delete.impact_releases', { count: impact.releases })}</li>
        <li>• {t('delete.impact_kits', { count: impact.kits })}</li>
        <li>• {t('delete.impact_files', { count: impact.files })}</li>
        <li>• {t('delete.impact_notes', { count: impact.notes })}</li>
      </ul>
      <p className="mt-3 text-[11px] text-zinc-500">{t('delete.backup_tip')}</p>
      <label className="mt-4 block text-xs">
        <span className="font-medium text-zinc-700">{t('delete.type_code', { code: font.tracking_code })}</span>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} className="mt-1 h-9 w-full rounded-md border border-rose-300 px-2 font-mono text-sm focus:border-rose-500 focus:outline-none" autoFocus />
      </label>
    </Dialog>
  );
}
