/**
 * fontRuntime — status sesi untuk style yang punya file asli:
 *  - mendaftarkan FontFace agar specimen memakai font sungguhan,
 *  - menyimpan hasil X-Ray lengkap (termasuk path glyph) di memori.
 * Kunci = `binary_key` style (kunci file di IndexedDB; salinan cloud di Supabase Storage bila dikonfigurasi). Path glyph tidak
 * dipersist; setelah reload, file diambil dari IndexedDB lalu di-X-Ray
 * ulang (deterministik).
 */
import { fontBinaryStore } from './fontBinaryStore.js';
import { xrayBuffer } from './xrayClient.js';
import { fetchFontBinary } from '../lib/foundryStorage.js';

const entries = new Map(); // binaryKey -> { cssFamily, summary, glyphs, fileName }
const inflight = new Map();
const listeners = new Set();

const emit = () => listeners.forEach((fn) => fn());
export const subscribeRuntime = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const getRuntime = (key) => (key ? entries.get(key) ?? null : null);

let faceSeq = 0;
async function registerFace(key, buffer) {
  faceSeq += 1;
  const cssFamily = `inv-${String(key).replace(/[^a-zA-Z0-9]/g, '')}-${faceSeq}`;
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

/** File sebuah key diganti/dihapus (`key`) atau semuanya direset (`null`) — cache turunan harus dibuang. */
const dropListeners = new Set();
export const onBinaryDropped = (fn) => (dropListeners.add(fn), () => dropListeners.delete(fn));
const notifyDropped = (key) => dropListeners.forEach((fn) => fn(key));

/** File font dari IndexedDB; perangkat lain / cache lokal kosong → Supabase Storage. null bila tidak ada. */
export async function loadFontBinary(key) {
  let stored = await fontBinaryStore.get(key);
  if (!stored?.buffer) {
    stored = await fetchFontBinary(key);
    if (!stored?.buffer) return null;
    await fontBinaryStore.put(key, { ...stored, buffer: stored.buffer.slice(0) });
  }
  return stored;
}

/** Dipanggil pipeline setelah upload. */
export function attachRuntime(key, buffer, report, fileName) {
  notifyDropped(key);
  return register(key, buffer, report, fileName);
}

async function register(key, buffer, report, fileName) {
  const cssFamily = await registerFace(key, buffer);
  entries.set(key, { cssFamily, summary: report.summary, glyphs: report.glyphs, fileName });
  emit();
  return entries.get(key);
}

/** Muat dari IndexedDB bila belum ada di memori. */
export function ensureRuntime(key) {
  if (!key) return Promise.resolve(null);
  if (entries.has(key)) return Promise.resolve(entries.get(key));
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    const stored = await loadFontBinary(key);
    if (!stored) return null;
    const report = await xrayBuffer(stored.buffer, stored.fileName);
    return register(key, stored.buffer, report, stored.fileName);
  })()
    .catch(() => null)
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export function dropRuntime(key) {
  entries.delete(key);
  notifyDropped(key);
  emit();
}

export function clearRuntime() {
  entries.clear();
  notifyDropped(null);
  emit();
}
