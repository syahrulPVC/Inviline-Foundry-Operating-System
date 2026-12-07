import { useRef, useState } from 'react';
import { Loader2, ScanLine } from 'lucide-react';
import { Button } from './ui.jsx';
import { useToast } from './Toaster.jsx';
import { useI18n } from '../i18n/index.jsx';
import { uploadAndXray, ACCEPTED_EXT } from '../services/fontPipeline.js';
import StyleReviewDialog from './StyleReviewDialog.jsx';

/**
 * Tombol "Upload & X-Ray Font". Setelah selesai, dialog hasil deteksi style
 * muncul agar pengguna bisa mengonfirmasi atau meng-override style.
 * onDone(font) dipanggil setelah sukses.
 */
export default function UploadXrayButton({ targetFontId = null, targetStyleId = null, onDone, onReviewClose, label, variant = 'accent', size = 'md' }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(null);
  const toast = useToast();
  const { t, tError } = useI18n();
  const single = Boolean(targetFontId);

  async function handle(files) {
    if (!files?.length) return;
    setBusy(true);
    const ok = [];
    for (const file of files) {
      try {
        const res = await uploadAndXray(file, { targetFontId: files.length === 1 ? targetFontId : null, targetStyleId: files.length === 1 ? targetStyleId : null });
        ok.push(res);
        toast(
          t('upload.toast_result', {
            code: res.font.tracking_code,
            family: res.summary.metadata.family ?? file.name,
            style: res.style.name,
            status: res.summary.status,
            errors: res.summary.counts.errors,
            warnings: res.summary.counts.warnings,
          }),
          res.summary.status === 'PASS' ? 'success' : 'error',
        );
      } catch (e) {
        toast(`${file.name}: ${tError(e)}`, 'error');
      }
    }
    setBusy(false);
    if (input.current) input.current.value = '';
    if (ok.length) {
      setResults(ok);
      onDone?.(ok[ok.length - 1].font);
    }
  }

  return (
    <>
      <input ref={input} type="file" accept={ACCEPTED_EXT.join(',')} multiple={!single} hidden onChange={(e) => handle([...e.target.files])} />
      <Button variant={variant} size={size} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <ScanLine className="size-4" />}
        {busy ? t('upload.running') : label ?? t('upload.button')}
      </Button>
      <StyleReviewDialog
        results={results}
        onClose={() => {
          setResults(null);
          onReviewClose?.();
        }}
      />
    </>
  );
}
