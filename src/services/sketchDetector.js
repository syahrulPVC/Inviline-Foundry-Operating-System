/**
 * Sketch Detector v1 — sisi browser: raster tiap artboard (.ai kompatibel PDF, atau SVG/PNG per
 * artboard), buang yang kosong/transparan, lalu nilai tier lewat sketchDefs. Satu SVG / halaman .ai
 * yang berisi banyak glyph dibaca sebagai lembar glyph.
 */
import { buildReference, readAlternates, readLigatures, readMultilingual, readPunctuation, REFERENCE_CHARS } from './glyphReader.js';
import { classifyFiles, dedupeArtboardFiles, evaluateTier, extOf, findShapes, hasInk, MAX_ARTBOARDS, mergeShapes, readSheet, rulesFor, SHEET_MIN_GLYPHS, submissionError } from './sketchDefs.js';

export const DETECTOR_VERSION = 'sketch-v1';
const SIZE = 256;
/** Resolusi lembar glyph: celah antar glyph harus tetap terlihat. */
const SHEET_SIZE = 4096;
/** Dokumen .ai dengan lebih banyak halaman = satu artboard per glyph. */
const MAX_SHEETS = 12;
const SHAPES = 'path,polygon,polyline,rect,circle,ellipse,use';

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) };
}
const inked = ({ canvas, ctx }) => hasInk(ctx.getImageData(0, 0, canvas.width, canvas.height).data);

const REFERENCE_FONTS = ['500 100px "Inter Variable"', '800 100px "Inter Variable"', '500 100px "Space Grotesk Variable"', '700 100px "JetBrains Mono Variable"'];
let reference = null;
/** Bentuk acuan dari font yang sudah dibawa aplikasi; dibuat sekali saat lembar pertama dibaca. */
function loadReference() {
  reference ??= (async () => {
    const { accented, stroked, whole, punct } = REFERENCE_CHARS;
    const chars = [...new Set(['H', 'ı', 'ȷ', ...punct, ...whole, ...Object.keys(stroked), ...Object.values(stroked), ...accented.flatMap((a) => [a.char, a.base])])];
    const fonts = [];
    for (const font of REFERENCE_FONTS) {
      await document.fonts.load(font, chars.join(''));
      const c = makeCanvas(220, 220);
      const draw = (ch) => {
        c.ctx.clearRect(0, 0, 220, 220);
        c.ctx.font = font;
        c.ctx.fillText(ch, 40, 150);
        const shapes = findShapes(c.ctx.getImageData(0, 0, 220, 220).data, 220, 220);
        return shapes.length ? shapes.reduce(mergeShapes) : null;
      };
      const missing = draw('\u{10FFFE}'); // kotak "karakter tidak ada"
      const glyphs = new Map();
      for (const ch of chars) {
        const g = draw(ch);
        if (g && !(missing && g.area === missing.area && g.x1 - g.x0 === missing.x1 - missing.x0)) glyphs.set(ch, g);
      }
      const H = glyphs.get('H');
      fonts.push({ h: H.y1 - H.y0, baseline: H.y1, glyphs });
    }
    return buildReference(fonts);
  })();
  return reference;
}

/** Kanvas lembar → { names, sections }, atau null bila isinya terlalu sedikit untuk sebuah lembar. */
export async function sheetFrom({ canvas, ctx }, labels, textBoxes = []) {
  // Font acuan gagal dimuat → glyph tetap dihitung, hanya tidak diberi nama.
  const ref = await loadReference().catch(() => {
    reference = null;
    return null;
  });
  const reader = ref && { punct: (rows, h) => readPunctuation(rows, h, ref), multi: (rows, h, own) => readMultilingual(rows, h, ref, own), liga: readLigatures, alt: readAlternates };
  const { width, height } = canvas;
  const inText = (s) => textBoxes.some((t) => (s.x0 + s.x1) / 2 > t.x0 && (s.x0 + s.x1) / 2 < t.x1 && (s.y0 + s.y1) / 2 > t.y0 && (s.y0 + s.y1) / 2 < t.y1);
  const shapes = findShapes(ctx.getImageData(0, 0, width, height).data, width, height).filter((s) => !inText(s));
  const sheet = readSheet(shapes, { width, height, labels, reader });
  return sheet.names.length >= SHEET_MIN_GLYPHS ? sheet : null;
}

/** Halaman .ai → lembar. Bentuk di dalam kotak teks (label) tidak dihitung. */
async function aiSheet(page, base) {
  const viewport = page.getViewport({ scale: SHEET_SIZE / Math.max(base.width, base.height) });
  const c = makeCanvas(viewport.width, viewport.height);
  await page.render({ canvasContext: c.ctx, canvas: c.canvas, viewport, background: 'rgba(0,0,0,0)' }).promise;
  const labels = [];
  const textBoxes = [];
  for (const i of (await page.getTextContent()).items) {
    if (!i.str?.trim()) continue;
    const [x, y] = viewport.convertToViewportPoint(i.transform[4], i.transform[5]);
    const size = i.height * viewport.scale;
    textBoxes.push({ x0: x - 2, x1: x + i.width * viewport.scale + 2, y0: y - size, y1: y + size * 0.3 });
    const last = labels.at(-1);
    if (last && Math.abs(last.y - y) < 2) last.text += i.str;
    else labels.push({ text: i.str, y });
  }
  return sheetFrom(c, labels, textBoxes);
}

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
      const blank = !inked(c);
      const sheet = !blank && doc.numPages <= MAX_SHEETS ? await aiSheet(page, base) : null;
      out.push({ name: labels?.[n - 1] ?? '', blank, sheet });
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

async function parseSvg(file) {
  const doc = new DOMParser().parseFromString(await file.text(), 'image/svg+xml');
  return doc.documentElement.nodeName.toLowerCase() === 'svg' ? doc : null;
}

/** SVG tanpa width/height tidak bisa digambar konsisten → ukuran diambil dari viewBox. */
function sizedSvg(doc, size) {
  const svg = doc.documentElement;
  const box = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const hasBox = box.length === 4 && box[2] > 0 && box[3] > 0;
  const [w, h] = hasBox ? [box[2], box[3]] : [parseFloat(svg.getAttribute('width')) || SIZE, parseFloat(svg.getAttribute('height')) || SIZE];
  const k = size / Math.max(w, h);
  if (!hasBox) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('width', String(w * k));
  svg.setAttribute('height', String(h * k));
  return { blob: new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' }), k, top: hasBox ? box[1] : 0 };
}

async function drawImage(blob, size) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = size / Math.max(img.naturalWidth, img.naturalHeight, 1);
    const c = makeCanvas(img.naturalWidth * k, img.naturalHeight * k);
    c.ctx.drawImage(img, 0, 0, c.canvas.width, c.canvas.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Garis dasar elemen <text> di koordinat dokumen (transform semua induknya diterapkan). */
function textBaseline(el) {
  const first = el.querySelector('tspan');
  const num = (name) => parseFloat(el.getAttribute(name) ?? first?.getAttribute(name)) || 0;
  let point = new DOMPoint(num('x'), num('y'));
  for (let n = el; n?.getAttribute; n = n.parentNode) {
    const list = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    list.setAttribute('transform', n.getAttribute('transform') ?? '');
    const m = list.transform.baseVal.consolidate()?.matrix;
    if (m) point = point.matrixTransform(m);
  }
  return point.y;
}

/** SVG → lembar. Digambar lewat <img> (tidak pernah dipasang ke halaman), tanpa teks labelnya. */
async function svgSheet(doc) {
  if (doc.querySelectorAll(SHAPES).length < SHEET_MIN_GLYPHS) return null;
  const labels = [...doc.querySelectorAll('text')].map((el) => ({ text: el.textContent.trim(), y: textBaseline(el), el })).filter((l) => l.text);
  labels.forEach((l) => l.el.remove());
  const { blob, k, top } = sizedSvg(doc, SHEET_SIZE);
  return sheetFrom(await drawImage(blob, SHEET_SIZE), labels.map(({ text, y }) => ({ text, y: (y - top) * k })));
}

/** File gambar yang tidak terbaca dihitung tidak valid (sama seperti kosong) dan dilaporkan. */
async function readImage(file) {
  try {
    const doc = extOf(file.name) === '.svg' ? await parseSvg(file) : null;
    const blank = !inked(await drawImage(doc ? sizedSvg(doc, SIZE).blob : file, SIZE));
    return { blank, unreadable: false, sheet: doc && !blank ? await svgSheet(doc) : null };
  } catch {
    return { blank: true, unreadable: true };
  }
}

/** Artboard berupa lembar diganti dengan glyph-glyph di dalamnya. */
const expandSheets = (boards) => boards.flatMap((b) => (b.sheet ? b.sheet.names.map((name) => ({ name, blank: false })) : [b]));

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
  const sections = boards.flatMap((b) => b.sheet?.sections ?? []);
  const cut = boards.reduce((n, b) => n + (b.sheet?.cut ?? 0), 0);
  const artboards = boards.length;
  boards = expandSheets(boards);
  if (boards.length > MAX_ARTBOARDS) throw submissionError('TOO_MANY', { max: MAX_ARTBOARDS });
  // Nama opsional dari .txt: satu nama per baris, urutan = urutan artboard / urutan baca lembar (baris kosong dipertahankan).
  const listed = files.names ? (await files.names.text()).split(/\r?\n/) : [];
  boards = boards.map((b, i) => ({ ...b, name: listed[i]?.trim() || b.name }));

  const valid = boards.filter((b) => !b.blank);
  const names = valid.map((b) => b.name);
  // .ai jarang membawa nama artboard; nama ekspor SVG/PNG yang tidak kosong ikut dipakai.
  if (source === 'ai') names.push(...expandSheets(exported).filter((b) => !b.blank).map((b) => b.name));
  const result = evaluateTier({ count: valid.length, names, rules: rulesFor(rules, category), targetTier });
  return {
    files,
    report: {
      detector: DETECTOR_VERSION,
      source,
      ai_failed: aiFailed,
      artboards,
      sections,
      cut,
      unnamed: valid.filter((b) => !b.name).length,
      auto_named: listed.some((n) => n.trim()) ? 0 : sections.reduce((n, s) => n + (s.read ?? []).filter(Boolean).length, 0),
      glyphs: valid.length,
      empty: boards.length - valid.length,
      unreadable: exported.filter((b) => b.unreadable).map((b) => b.name),
      empty_names: boards.map((b, i) => (b.blank ? b.name || `#${i + 1}` : null)).filter(Boolean),
      ...result,
    },
  };
}
