/**
 * Sketch Detector v1 — sisi browser: raster tiap artboard (.ai kompatibel PDF, atau SVG/PNG per
 * artboard), buang yang kosong/transparan, lalu nilai tier lewat sketchDefs.
 */
import { classifyFiles, dedupeArtboardFiles, evaluateTier, extOf, hasInk, MAX_ARTBOARDS, rulesFor, submissionError } from './sketchDefs.js';

export const DETECTOR_VERSION = 'sketch-v1';
const SIZE = 256;

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) };
}
const inked = ({ canvas, ctx }) => hasInk(ctx.getImageData(0, 0, canvas.width, canvas.height).data);

/** Halaman PDF di dalam .ai → [{ name, blank }]. Melempar AI_PARSE_FAILED bila tak ada konten PDF. */
async function readAi(file, onProgress) {
  let task = null;
  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
    task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
    const doc = await task.promise;
    if (doc.numPages > MAX_ARTBOARDS) throw submissionError('TOO_MANY', { max: MAX_ARTBOARDS });
    const labels = await doc.getPageLabels();
    const out = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n);
      if (n === 1) {
        // Illustrator tanpa "Create PDF Compatible File" menyimpan satu halaman berisi peringatan.
        const text = (await page.getTextContent()).items.map((i) => i.str ?? '').join(' ');
        if (/saved without PDF Content/i.test(text)) throw submissionError('AI_PARSE_FAILED');
      }
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: SIZE / Math.max(base.width, base.height) });
      const c = makeCanvas(viewport.width, viewport.height);
      await page.render({ canvasContext: c.ctx, canvas: c.canvas, viewport, background: 'rgba(0,0,0,0)' }).promise;
      out.push({ name: labels?.[n - 1] ?? '', blank: !inked(c) });
      page.cleanup();
      onProgress?.(n, doc.numPages);
    }
    return out;
  } catch (e) {
    if (e?.code === 'TOO_MANY') throw e;
    throw submissionError('AI_PARSE_FAILED', undefined, e);
  } finally {
    await task?.destroy().catch(() => {});
  }
}

/** SVG tanpa width/height tidak bisa digambar konsisten → ukuran diambil dari viewBox. */
async function sizedSvg(file) {
  const doc = new DOMParser().parseFromString(await file.text(), 'image/svg+xml');
  const svg = doc.documentElement;
  if (svg.nodeName.toLowerCase() !== 'svg') return file;
  const box = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const [w, h] = box.length === 4 && box[2] > 0 && box[3] > 0 ? [box[2], box[3]] : [parseFloat(svg.getAttribute('width')) || SIZE, parseFloat(svg.getAttribute('height')) || SIZE];
  const k = SIZE / Math.max(w, h);
  if (box.length !== 4) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('width', String(w * k));
  svg.setAttribute('height', String(h * k));
  return new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' });
}

/** File gambar yang tidak terbaca dihitung tidak valid (sama seperti kosong) dan dilaporkan. */
async function readImage(file) {
  let url = null;
  try {
    url = URL.createObjectURL(extOf(file.name) === '.svg' ? await sizedSvg(file) : file);
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = SIZE / Math.max(img.naturalWidth, img.naturalHeight, 1);
    const c = makeCanvas(img.naturalWidth * k, img.naturalHeight * k);
    c.ctx.drawImage(img, 0, 0, c.canvas.width, c.canvas.height);
    return { blank: !inked(c), unreadable: false };
  } catch {
    return { blank: true, unreadable: true };
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

/**
 * Jalankan detector. Bila `.ai` gagal di-parse dan tidak ada SVG/PNG → error AI_PARSE_FAILED
 * (designer wajib melampirkan ekspor per artboard).
 * @returns {Promise<{ files: object, report: object }>}
 */
export async function detectSketch(fileList, { rules, category, targetTier, onProgress }) {
  const files = classifyFiles([...fileList]);
  let source = null;
  let aiFailed = false;
  let boards = [];
  if (files.ai) {
    try {
      boards = await readAi(files.ai, onProgress);
      source = 'ai';
    } catch (e) {
      if (e.code !== 'AI_PARSE_FAILED' || !files.artboards.length) throw e;
      aiFailed = true;
    }
  }
  const exported = [];
  const unique = dedupeArtboardFiles(files.artboards);
  for (const [i, { stem, file }] of unique.entries()) {
    exported.push({ name: stem, ...(await readImage(file)) });
    onProgress?.(i + 1, unique.length);
  }
  if (!source) {
    boards = exported;
    source = 'export';
  }
  // Nama opsional dari .txt: satu nama per baris, urutan = urutan artboard (baris kosong dipertahankan).
  const listed = files.names ? (await files.names.text()).split(/\r?\n/) : [];
  boards = boards.map((b, i) => ({ ...b, name: listed[i]?.trim() || b.name }));

  const valid = boards.filter((b) => !b.blank);
  const names = valid.map((b) => b.name);
  // .ai jarang membawa nama artboard; nama ekspor SVG/PNG yang tidak kosong ikut dipakai.
  if (source === 'ai') names.push(...exported.filter((b) => !b.blank).map((b) => b.name));
  const result = evaluateTier({ count: valid.length, names, rules: rulesFor(rules, category), targetTier });
  return {
    files,
    report: {
      detector: DETECTOR_VERSION,
      source,
      ai_failed: aiFailed,
      artboards: boards.length,
      glyphs: valid.length,
      empty: boards.length - valid.length,
      unreadable: exported.filter((b) => b.unreadable).map((b) => b.name),
      empty_names: boards.map((b, i) => (b.blank ? b.name || `#${i + 1}` : null)).filter(Boolean),
      ...result,
    },
  };
}
