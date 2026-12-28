/**
 * Sketch Detector v1 — sisi browser: raster tiap artboard (.ai kompatibel PDF, atau SVG/PNG per
 * artboard), buang yang kosong/transparan, lalu nilai tier lewat sketchDefs. Satu SVG / halaman .ai
 * yang berisi banyak glyph dibaca sebagai lembar glyph.
 */
import symbolFont from '../assets/glyph-reference/symbols.woff?url';
import { sketchFoundry } from './foundryCheck.js';
import { buildReference, readAlternates, readLigatures, readMixed, readMultilingual, readOrdered, readPunctuation, REFERENCE_CHARS } from './glyphReader.js';
import { classifyFiles, dedupeArtboardFiles, evaluateTier, extOf, findShapes, hasInk, MAX_ARTBOARDS, mergeShapes, readSheet, rulesFor, SHEET_MIN_GLYPHS, sheetHeads, submissionError } from './sketchDefs.js';
import { alignedCells, countCells, eraseGrid, FAINT_LINES, fillCells, findCells, isBorder, isDecor, sheetMask, joinPieces, splitTexts } from './sheetLayout.js';

export const DETECTOR_VERSION = 'sketch-v1';
const SIZE = 256;
/** Resolusi lembar glyph: celah antar glyph harus tetap terlihat. */
const SHEET_SIZE = 4096;
/** Dokumen .ai dengan lebih banyak halaman = satu artboard per glyph. */
const MAX_SHEETS = 12;
/** Garis kotak 0,1 pt pada SVG nyaris tak terlihat; cukup untuk menemukan kotaknya, bukan untuk membaca glyph. */
const HAIRLINE = 3;
const SHAPES = 'path,polygon,polyline,rect,circle,ellipse,use';

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) };
}
const inked = ({ canvas, ctx }) => hasInk(ctx.getImageData(0, 0, canvas.width, canvas.height).data);

/**
 * Font bawaan aplikasi tidak memuat ‡ ≠ ≤ ≥ ≈ ‰ ˛ ˘ ˙ dan beberapa simbol lain (SYMBOL_CHARS). Tanpa font ini browser
 * meminjam font sistem, sehingga hasil bacaan berbeda di tiap komputer.
 */
const SYMBOL_FONT = 'Glyph Reference Symbols';
const REFERENCE_FONTS = ['500 100px "Inter Variable"', '800 100px "Inter Variable"', '500 100px "Space Grotesk Variable"', '700 100px "JetBrains Mono Variable"'].map((f) => `${f}, "${SYMBOL_FONT}"`);
let reference = null;
/** Bentuk acuan dari font yang sudah dibawa aplikasi; dibuat sekali saat lembar pertama dibaca. */
function loadReference() {
  reference ??= (async () => {
    const { basic, accented, stroked, whole, punct } = REFERENCE_CHARS;
    const chars = [...new Set([...basic, 'ı', 'ȷ', ...punct, ...whole, ...Object.keys(stroked), ...Object.values(stroked), ...accented.flatMap((a) => [a.char, a.base])])];
    const fonts = [];
    document.fonts.add(await new FontFace(SYMBOL_FONT, `url(${symbolFont})`, { weight: '100 900' }).load());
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
async function sheetFrom({ canvas, ctx }, texts, { textBoxes = [], paths = [], svg = false } = {}) {
  // Font acuan gagal dimuat → glyph tetap dihitung, hanya tidak diberi nama.
  const ref = await loadReference().catch(() => {
    reference = null;
    return null;
  });
  const reader = ref && { order: (glyphs, h, slots) => readOrdered(glyphs, h, slots, ref), punct: (rows, h, own, suffix, expected) => readPunctuation(rows, h, ref, expected), multi: (rows, h, own) => readMultilingual(rows, h, ref, own), liga: readLigatures, alt: readAlternates, mixed: readMixed };
  const { width, height } = canvas;
  const inText = (s) => textBoxes.some((t) => (s.x0 + s.x1) / 2 > t.x0 && (s.x0 + s.x1) / 2 < t.x1 && (s.y0 + s.y1) / 2 > t.y0 && (s.y0 + s.y1) / 2 < t.y1);
  const { data } = ctx.getImageData(0, 0, width, height);
  const layout = splitTexts(texts);
  const mask = sheetMask(data, width, height, svg && layout.captions.length ? FAINT_LINES : undefined);
  const spaces = findShapes(data, width, height, (svg ? sheetMask(data, width, height, HAIRLINE) : mask).map((v) => 1 - v));
  eraseGrid(mask, width, height);
  const inked = findShapes(data, width, height, mask).filter((s) => !isBorder(s, spaces));
  const drawn = inked.filter((s) => !inText(s));
  const found = findCells(spaces, width, height);
  const cells = alignedCells(found, drawn);
  const { shapes, typed } = fillCells(cells, drawn.filter((s) => !isDecor(s, cells)), inked, texts, mergeShapes);
  // Path yang hasil akhirnya tertutup / sewarna latar bukan glyph.
  const visible = paths.filter((p) => p.runs.reduce((n, r) => n + mask[r.y0 * width + ((r.x0 + r.x1) >> 1)], 0) > 0.5 * p.runs.length);
  const sheet = readSheet(shapes, { width, height, ...layout, paths: visible, reader });
  if (sheet.names.length < SHEET_MIN_GLYPHS && cells.length < SHEET_MIN_GLYPHS) return null;
  return { ...sheet, boxes: cells.length ? { ...countCells(cells, sheetHeads(layout.labels), texts), typed, skipped: found.length - cells.length } : null };
}

/** Terlalu banyak path = ilustrasi, bukan lembar glyph. */
const MAX_PATHS = 3000;
/** Catat setiap path terisi yang digambar pdf.js di kanvas ini. */
function recordFills(ctx) {
  const fills = [];
  ctx.fill = function fill(path, rule) {
    if (path instanceof Path2D && fills.length <= MAX_PATHS) fills.push({ path, rule, matrix: this.getTransform() });
    return CanvasRenderingContext2D.prototype.fill.apply(this, arguments);
  };
  return fills;
}
/** Path terisi → bentuk piksel masing-masing. Dicari dulu di kanvas kecil, lalu digambar penuh hanya di kotaknya. */
function pathShapes(fills, width, height) {
  if (fills.length > MAX_PATHS) return [];
  const STEP = 16;
  const small = makeCanvas(Math.ceil(width / STEP), Math.ceil(height / STEP));
  const draw = ({ ctx }, { path, rule, matrix }, x, y, k) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(new DOMMatrix([k, 0, 0, k, -x * k, -y * k]).multiply(matrix));
    ctx.fill(path, rule ?? 'nonzero');
    return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
  };
  const out = [];
  for (const f of fills) {
    const data = draw(small, f, 0, 0, 1 / STEP);
    const w = small.canvas.width;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
    for (let i = 3; i < data.length; i += 4) {
      if (!data[i]) continue;
      const x = (i >> 2) % w;
      const y = Math.floor((i >> 2) / w);
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
    // Latar & hiasan besar tidak perlu dipisah.
    if (x1 < 0 || (x1 - x0) * STEP > width / 4 || (y1 - y0) * STEP > height / 4) continue;
    const [left, top] = [(x0 - 1) * STEP, (y0 - 1) * STEP];
    const box = makeCanvas((x1 - x0 + 3) * STEP, (y1 - y0 + 3) * STEP);
    const shapes = findShapes(draw(box, f, left, top, 1), box.canvas.width, box.canvas.height);
    if (!shapes.length) continue;
    const s = shapes.reduce(mergeShapes);
    const runs = s.runs.map((r) => ({ ...r, x0: r.x0 + left, x1: r.x1 + left, y0: r.y0 + top, y1: r.y1 + top })).filter((r) => r.y0 >= 0 && r.y0 < height);
    if (runs.length) out.push({ ...s, x0: s.x0 + left, x1: s.x1 + left, y0: s.y0 + top, y1: s.y1 + top, runs });
  }
  return out;
}

/** Halaman .ai → lembar. Bentuk di dalam kotak teks (label) tidak dihitung. */
async function aiSheet(page, base, optionalContent) {
  const viewport = page.getViewport({ scale: SHEET_SIZE / Math.max(base.width, base.height) });
  const c = makeCanvas(viewport.width, viewport.height);
  const fills = recordFills(c.ctx);
  await page.render({ canvasContext: c.ctx, canvas: c.canvas, viewport, background: 'rgba(0,0,0,0)' }).promise;
  delete c.ctx.fill;
  const texts = [];
  const textBoxes = [];
  // Teks di layer tersembunyi tetap dibaca sebagai judul & label, tetapi tidak menutupi gambar di atasnya.
  const layers = await optionalContent;
  const open = [];
  for (const i of (await page.getTextContent({ includeMarkedContent: true })).items) {
    if (i.type?.startsWith('begin')) open.push(!i.id || layers.isVisible({ type: 'OCG', id: i.id }));
    else if (i.type === 'endMarkedContent') open.pop();
    if (!i.str?.trim()) continue;
    const hidden = open.includes(false);
    const [x, y] = viewport.convertToViewportPoint(i.transform[4], i.transform[5]);
    const size = i.height * viewport.scale;
    if (!hidden) textBoxes.push({ x0: x - 2, x1: x + i.width * viewport.scale + 2, y0: y - size, y1: y + size * 0.3 });
    texts.push({ text: i.str, x: x + (i.width * viewport.scale) / 2, y, size, hidden });
  }
  return sheetFrom(c, texts, { textBoxes, paths: pathShapes(fills, c.canvas.width, c.canvas.height) });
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
      const sheet = !blank && doc.numPages <= MAX_SHEETS ? await aiSheet(page, base, doc.getOptionalContentConfig()) : null;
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
  return { blob: new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' }), k, left: hasBox ? box[0] : 0, top: hasBox ? box[1] : 0 };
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

/** Aturan `font-size` di <style> dokumen → [{ selector, size }]. Illustrator menaruh ukuran teks di kelas CSS. */
function fontSizes(doc) {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync([...doc.querySelectorAll('style')].map((s) => s.textContent).join('\n'));
  return [...sheet.cssRules].filter((r) => r.style?.fontSize).map((r) => ({ selector: r.selectorText, size: parseFloat(r.style.fontSize) }));
}

/** Isi elemen <text> → [{ text, x (tengah), y, size }] di koordinat dokumen (transform semua induknya diterapkan). */
function textItems(el, rules) {
  const chain = [];
  for (let n = el; n?.getAttribute; n = n.parentNode) {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('transform', n.getAttribute('transform') ?? '');
    const m = g.transform.baseVal.consolidate()?.matrix;
    if (m) chain.push(m);
  }
  const sizeOf = (n) => {
    for (let e = n; e?.getAttribute; e = e.parentNode) {
      const size = parseFloat(e.style?.fontSize) || rules.findLast((r) => e.matches(r.selector))?.size || parseFloat(e.getAttribute('font-size'));
      if (size) return size;
    }
    return 12;
  };
  const list = (n, name) => (n.getAttribute(name) ?? '').trim().split(/[\s,]+/).map(parseFloat).filter(Number.isFinite);
  const pieces = [];
  let y = 0;
  // Teks langsung di <text> maupun di dalam <tspan>, sesuai urutan dokumen.
  const walk = (n) => {
    const xs = list(n, 'x');
    let start = xs[0] ?? (n === el ? 0 : null);
    y = list(n, 'y')[0] ?? y;
    const size = sizeOf(n);
    for (const child of n.childNodes) {
      if (child.nodeType === 1) {
        walk(child);
        start = null;
      }
      if (child.nodeType !== 3) continue;
      const text = child.data.replace(/[\r\n]+/g, '');
      const chars = [...text];
      if (!text) continue;
      // Posisi per karakter (`x="1 2 3"`) dipisah; kalau tidak, satu potong teks.
      if (xs.length > 1 && xs.length === chars.length) chars.forEach((c, i) => pieces.push({ text: c, x: xs[i], y, size }));
      else if (text.trim() || start === null) pieces.push({ text, x: start, y, size });
      else continue;
      start = null;
    }
  };
  walk(el);
  return joinPieces(pieces).map(({ text, x, y: base, size }) => {
    let p = new DOMPoint(x + [...text].length * 0.25 * size, base);
    let q = new DOMPoint(x, base - size);
    for (const m of chain) [p, q] = [p.matrixTransform(m), q.matrixTransform(m)];
    return { text, x: p.x, y: p.y, size: Math.abs(p.y - q.y) };
  });
}

/** SVG → lembar. Digambar lewat <img> (tidak pernah dipasang ke halaman), tanpa teks labelnya. */
async function svgSheet(doc) {
  if (doc.querySelectorAll(SHAPES).length < SHEET_MIN_GLYPHS) return null;
  const els = [...doc.querySelectorAll('text')];
  const rules = fontSizes(doc);
  const texts = els.flatMap((el) => textItems(el, rules));
  els.forEach((el) => el.remove());
  const { blob, k, left, top } = sizedSvg(doc, SHEET_SIZE);
  return sheetFrom(await drawImage(blob, SHEET_SIZE), texts.map((t) => ({ text: t.text, x: (t.x - left) * k, y: (t.y - top) * k, size: t.size * k })), { svg: true });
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

/** Kotak template dari semua lembar; null bila tidak ada. */
const joinBoxes = (list) => (list.length ? { total: list.reduce((n, b) => n + b.total, 0), empty: list.reduce((n, b) => n + b.empty, 0), typed: list.reduce((n, b) => n + b.typed, 0), skipped: list.reduce((n, b) => n + b.skipped, 0), sections: list.flatMap((b) => b.sections) } : null);
/** Artboard berupa lembar diganti dengan glyph-glyph di dalamnya. */
const expandSheets = (boards) => boards.flatMap((b) => (b.sheet ? b.sheet.names.map((name) => ({ name, blank: false })) : [b]));

/**
 * Jalankan detector. Bila `.ai` gagal di-parse dan tidak ada SVG/PNG → error AI_PARSE_FAILED
 * (designer wajib melampirkan ekspor per artboard). `onProgress(done, total)`.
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
  // Nama opsional dari .txt: satu nama per baris, urutan = urutan artboard / urutan baca lembar (baris kosong dipertahankan).
  const listed = files.names ? (await files.names.text()).split(/\r?\n/) : [];
  const sections = boards.flatMap((b) => b.sheet?.sections ?? []);
  const cut = boards.reduce((n, b) => n + (b.sheet?.cut ?? 0), 0);
  const boxes = joinBoxes(boards.map((b) => b.sheet?.boxes).filter(Boolean));
  const artboards = boards.length;
  boards = expandSheets(boards);
  if (boards.length > MAX_ARTBOARDS) throw submissionError('TOO_MANY', { max: MAX_ARTBOARDS });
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
      ...(boxes && { boxes }),
      cut,
      unnamed: valid.filter((b) => !b.name).length,
      auto_named: listed.some((n) => n.trim()) ? 0 : sections.reduce((n, s) => n + (s.read ?? []).filter(Boolean).length, 0),
      glyphs: valid.length,
      empty: boards.length - valid.length,
      unreadable: exported.filter((b) => b.unreadable).map((b) => b.name),
      empty_names: boards.map((b, i) => (b.blank ? b.name || `#${i + 1}` : null)).filter(Boolean),
      foundry: sketchFoundry(names),
      ...result,
    },
  };
}
