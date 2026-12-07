/**
 * fontRuntime — status sesi untuk font yang punya file asli:
 *  - mendaftarkan FontFace agar specimen memakai font sungguhan,
 *  - menyimpan hasil X-Ray lengkap (termasuk path glyph) di memori.
 * Path glyph tidak dipersist (terlalu besar untuk localStorage); setelah
 * reload, file diambil dari IndexedDB lalu di-X-Ray ulang (deterministik).
 */
import { fontBinaryStore } from './fontBinaryStore.js';
import { xrayBuffer } from './xrayClient.js';

const entries = new Map(); // fontId -> { cssFamily, summary, glyphs, fileName }
const inflight = new Map();
const listeners = new Set();

const emit = () => listeners.forEach((fn) => fn());
export const subscribeRuntime = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const getRuntime = (fontId) => entries.get(fontId) ?? null;

async function registerFace(fontId, buffer) {
  const cssFamily = `inv-${fontId}-${Date.now().toString(36)}`;
  if (typeof FontFace === 'undefined') return null;
  try {
    const face = new FontFace(cssFamily, buffer.slice(0));
    await face.load();
    document.fonts.add(face);
    return cssFamily;
  } catch {
    return null; // browser menolak file — specimen pakai fallback, X-Ray tetap jalan
  }
}

/** Dipanggil pipeline setelah upload. */
export async function attachRuntime(fontId, buffer, report, fileName) {
  const cssFamily = await registerFace(fontId, buffer);
  entries.set(fontId, { cssFamily, summary: report.summary, glyphs: report.glyphs, fileName });
  emit();
  return entries.get(fontId);
}

/** Muat dari IndexedDB bila belum ada di memori. */
export function ensureRuntime(fontId) {
  if (entries.has(fontId)) return Promise.resolve(entries.get(fontId));
  if (inflight.has(fontId)) return inflight.get(fontId);
  const p = (async () => {
    const stored = await fontBinaryStore.get(fontId);
    if (!stored?.buffer) return null;
    const report = await xrayBuffer(stored.buffer, stored.fileName);
    return attachRuntime(fontId, stored.buffer, report, stored.fileName);
  })()
    .catch(() => null)
    .finally(() => inflight.delete(fontId));
  inflight.set(fontId, p);
  return p;
}

export function dropRuntime(fontId) {
  entries.delete(fontId);
  emit();
}
