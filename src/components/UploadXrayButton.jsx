import { useRef, useState } from 'react';
import { Loader2, ScanLine } from 'lucide-react';
import { Button } from './ui.jsx';
import { useToast } from './Toaster.jsx';
import { uploadAndXray, ACCEPTED_EXT } from '../services/fontPipeline.js';

/** Tombol "Upload & X-Ray Font". onDone(font) dipanggil setelah sukses. */
export default function UploadXrayButton({ targetFontId = null, onDone, label = 'Upload & X-Ray Font (.otf/.ttf/.woff2)', variant = 'accent', size = 'md' }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function handle(files) {
    if (!files?.length) return;
    setBusy(true);
    let last = null;
    for (const file of files) {
      try {
        const { font, summary } = await uploadAndXray(file, { targetFontId: files.length === 1 ? targetFontId : null });
        last = font;
        toast(
          `${font.tracking_code} · ${summary.metadata.family ?? file.name}: X-Ray ${summary.status} (${summary.counts.errors} error, ${summary.counts.warnings} warning)`,
          summary.status === 'PASS' ? 'success' : 'error',
        );
      } catch (e) {
        toast(`${file.name}: ${e.message}`, 'error');
      }
    }
    setBusy(false);
    if (input.current) input.current.value = '';
    if (last) onDone?.(last);
  }

  return (
    <>
      <input ref={input} type="file" accept={ACCEPTED_EXT.join(',')} multiple={!targetFontId} hidden onChange={(e) => handle([...e.target.files])} />
      <Button variant={variant} size={size} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <ScanLine className="size-4" />}
        {busy ? 'Menjalankan X-Ray…' : label}
      </Button>
    </>
  );
}
