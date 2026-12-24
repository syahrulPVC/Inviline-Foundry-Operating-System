/**
 * Pembaca kedua (Claude) — sisi browser: gambar potongan glyph bernomor, kirim ke server, gabungkan hasilnya.
 * Tidak pernah melempar: bila AI tidak tersedia, bacaan lokal dipakai apa adanya dan alasannya dilaporkan.
 */
import { getSupabase } from '../lib/supabase.js';
import { applyReading, MAX_PAGES, PAGE_COLUMNS, pageContext, pagesOf } from './glyphAi.js';

export const GLYPH_ENDPOINT = '/api/read-glyphs';
const CELL = { w: 168, h: 184, cap: 72, base: 132 };
const TIMEOUT_MS = 115_000;
/** Isi halaman → jawaban. Ganti tier / kategori tidak membayar pembacaan yang sama dua kali. */
const cache = new Map();

/** Satu halaman potongan glyph → PNG base64. Garis tipis = baseline & tinggi huruf besar, agar posisi tanda terlihat. */
function drawPage(page, h) {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_COLUMNS * CELL.w;
  canvas.height = Math.ceil(page.length / PAGE_COLUMNS) * CELL.h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  page.forEach(({ glyph, baseline }, i) => {
    const [left, top] = [(i % PAGE_COLUMNS) * CELL.w, Math.floor(i / PAGE_COLUMNS) * CELL.h];
    ctx.strokeStyle = '#999';
    ctx.strokeRect(left + 0.5, top + 0.5, CELL.w, CELL.h);
    ctx.fillStyle = '#f6b3b3';
    ctx.fillRect(left + 1, top + CELL.base, CELL.w - 1, 1);
    ctx.fillRect(left + 1, top + CELL.base - CELL.cap, CELL.w - 1, 1);
    ctx.fillStyle = '#06c';
    ctx.font = '600 15px sans-serif';
    ctx.fillText(String(i + 1), left + 6, top + 18);
    const [w, gh] = [glyph.x1 - glyph.x0, glyph.y1 - glyph.y0];
    const shape = document.createElement('canvas');
    [shape.width, shape.height] = [w, gh];
    const s = shape.getContext('2d');
    for (const r of glyph.runs) s.fillRect(r.x0 - glyph.x0, r.y0 - glyph.y0, r.x1 - r.x0, r.y1 - r.y0);
    // Skala sama untuk semua, kecuali glyph yang terlalu besar untuk kotaknya.
    const k = Math.min(CELL.cap / h, (CELL.w - 12) / w, (CELL.h - 26) / gh);
    const y = Math.min(Math.max(top + CELL.base + (glyph.y0 - baseline) * k, top + 22), top + CELL.h - 4 - gh * k);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(shape, left + (CELL.w - w * k) / 2, y, w * k, gh * k);
  });
  return canvas.toDataURL('image/png').split(',')[1];
}

async function readPage(page, sheet, token) {
  const body = JSON.stringify({ image: drawPage(page, sheet.h), count: page.length, sections: pageContext(page, sheet.kinds) });
  if (cache.has(body)) return cache.get(body);
  let res;
  try {
    res = await fetch(GLYPH_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    return { reason: e?.name === 'TimeoutError' ? 'API_TIMEOUT' : 'ENDPOINT_UNREACHABLE' };
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(json?.glyphs)) return { reason: json?.error ?? `HTTP_${res.status}` };
  const out = { glyphs: json.glyphs, model: json.model ?? null };
  cache.set(body, out);
  return out;
}

/**
 * Baca ulang lembar-lembar dengan Claude.
 * @returns {Promise<{ sheets: object[], ai: { status: 'ok'|'partial'|'off', reason: string|null, model: string|null, checked: number, changed: number } | null }>}
 *   `ai` null bila tidak ada glyph yang perlu dilihat.
 */
export async function readWithAi(sheets, onProgress) {
  const jobs = sheets.flatMap((sheet, i) => pagesOf(sheet.doubt).map((page, p) => ({ sheet, i, page, p }))).slice(0, MAX_PAGES);
  if (!jobs.length) return { sheets, ai: null };
  const token = await getSupabase().then((c) => c?.auth.getSession()).then((r) => r?.data?.session?.access_token ?? null).catch(() => null);
  let done = 0;
  onProgress?.(0, jobs.length);
  const run = async (job) => {
    const r = await readPage(job.page, job.sheet, token).catch(() => ({ reason: 'API_ERROR' }));
    onProgress?.((done += 1), jobs.length);
    return r;
  };
  const results = await Promise.all(jobs.map(run));
  const good = results.filter((r) => r.glyphs);
  if (!good.length) return { sheets, ai: { status: 'off', reason: results[0].reason, model: null, checked: 0, changed: 0 } };
  let changed = 0;
  const next = sheets.map((sheet, i) => {
    const answers = [];
    jobs.forEach((job, j) => { if (job.i === i) answers[job.p] = results[j].glyphs ?? null; });
    const read = applyReading(sheet, answers);
    changed += read.changed;
    return read;
  });
  const total = sheets.reduce((n, s) => n + s.doubt.length, 0);
  const checked = jobs.reduce((n, job, j) => n + (results[j].glyphs ? job.page.length : 0), 0);
  return { sheets: next, ai: { status: checked === total ? 'ok' : 'partial', reason: results.find((r) => r.reason)?.reason ?? null, model: good[0].model, checked, changed } };
}
