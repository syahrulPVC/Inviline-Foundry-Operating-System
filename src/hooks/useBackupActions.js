import { useRef } from 'react';
import storage from '../services/storageService.js';
import { fontBinaryStore } from '../services/fontBinaryStore.js';
import { clearRuntime } from '../services/fontRuntime.js';
import { seedData } from '../data/seedFonts.js';
import { useToast } from '../components/Toaster.jsx';
import { useI18n } from '../i18n/index.jsx';

/**
 * Aksi backup JSON bersama (sidebar `...`, halaman Backup & Data).
 * Hanya memanggil API publik storageService — tidak mengubah format data.
 * Kembalikan juga `inputProps` untuk <input type="file" hidden {...inputProps} />.
 */
export function useBackupActions() {
  const importRef = useRef(null);
  const toast = useToast();
  const { t, tError } = useI18n();

  async function onImport(file) {
    if (!file) return;
    try {
      const summary = storage.importBackup(await file.text(), { mode: 'replace' });
      clearRuntime();
      toast(t('backup.restored', { summary: Object.entries(summary).map(([k, v]) => `${k} ${v}`).join(', ') }), 'success');
    } catch (e) {
      toast(e instanceof SyntaxError ? t('errors.BACKUP_INVALID') : tError(e), 'error');
    }
    if (importRef.current) importRef.current.value = '';
  }

  async function reset() {
    if (!window.confirm(t('backup.reset_confirm'))) return;
    storage.resetAll();
    await fontBinaryStore.clear();
    clearRuntime();
    storage.seedIfEmpty(seedData);
    toast(t('backup.reset_done'), 'info');
  }

  return {
    exportJson: () => storage.downloadBackup(),
    pickImport: () => importRef.current?.click(),
    reset,
    inputProps: {
      ref: importRef,
      type: 'file',
      accept: 'application/json,.json',
      hidden: true,
      onChange: (e) => onImport(e.target.files[0]),
    },
  };
}
