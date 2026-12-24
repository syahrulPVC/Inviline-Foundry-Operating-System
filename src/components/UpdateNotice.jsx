import { RefreshCw } from 'lucide-react';
import { useAppUpdate } from '../hooks/useAppUpdate.js';
import { useI18n } from '../i18n/index.jsx';
import { Button } from './ui.jsx';

/** Bilah di atas aplikasi saat tab ini masih menjalankan versi lama. */
export default function UpdateNotice() {
  const { t } = useI18n();
  const { available, dismiss } = useAppUpdate();
  return (
    <div role="status" className="shrink-0">
      {available && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-strong bg-panel-solid px-4 py-2.5 text-[13px] text-ink sm:px-8">
          <span className="min-w-0 flex-1 basis-60">
            <strong className="font-semibold">{t('update.title')}</strong> <span className="text-ink-2">{t('update.body')}</span>
          </span>
          <span className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={dismiss}>{t('update.later')}</Button>
            <Button size="sm" variant="primary" onClick={() => window.location.reload()}><RefreshCw className="size-3.5" aria-hidden="true" /> {t('update.reload')}</Button>
          </span>
        </div>
      )}
    </div>
  );
}
