import { useRef } from 'react';
import storage from '../services/storageService.js';
import { fontBinaryStore } from '../services/fontBinaryStore.js';
import { clearRuntime } from '../services/fontRuntime.js';
import { useToast } from '../components/Toaster.jsx';
import { useI18n } from '../i18n/index.jsx';
import { getSession } from '../services/authService.js';
import { canDo } from '../services/accessPolicy.js';

/**
 * Aksi backup JSON bersama (sidebar `...`, halaman Backup & Data).
 * Hanya memanggil API publik storageService — tidak mengubah format data.
 * Kembalikan juga `inputProps` untuk <input type="file" hidden {...inputProps} />.
 * Semua aksi di sini khusus admin: dicek ulang terhadap peran sesi saat dipanggil
 * (lapisan kedua di bawah tombol yang disembunyikan untuk peran tim).
 */
export function useBackupActions() {
  const importRef = useRef(null);
  const toast = useToast();
  const { t, tError } = useI18n();
  const allowed = (action) => {
    if (canDo(getSession()?.role, action)) return true;
    toast(t('access.action_locked', { action: t(`access.action_${action}`) }), 'error');
    return false;
  };

  async function onImport(file) {
    if (!file) return;
    if (!allowed('data_backup')) {
      if (importRef.current) importRef.current.value = '';
      return;
    }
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
    if (!allowed('data_reset')) return;
    if (!window.confirm(t('backup.reset_confirm'))) return;
    storage.resetAll();
    await fontBinaryStore.clear();
    clearRuntime();
    // Kembali ke workspace kosong — tanpa auto-reseed data contoh.
    storage.initIfNeeded();
    toast(t('backup.reset_done'), 'info');
  }

  return {
    exportJson: () => allowed('data_backup') && storage.downloadBackup(),
    pickImport: () => allowed('data_backup') && importRef.current?.click(),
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
