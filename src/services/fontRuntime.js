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

/** Dipanggil pipeline setelah upload. */
export async function attachRuntime(key, buffer, report, fileName) {
  dropPreview(key); // file baru/ulang → face preview lama tidak berlaku lagi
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
    let stored = await fontBinaryStore.get(key);
    if (!stored?.buffer) {
      // Perangkat lain / cache lokal kosong → ambil dari Supabase Storage bila tersedia.
      stored = await fetchFontBinary(key);
      if (!stored?.buffer) return null;
      await fontBinaryStore.put(key, { ...stored, buffer: stored.buffer.slice(0) });
    }
    const report = await xrayBuffer(stored.buffer, stored.fileName);
    return attachRuntime(key, stored.buffer, report, stored.fileName);
  })()
    .catch(() => null)
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export function dropRuntime(key) {
  entries.delete(key);
  dropPreview(key);
  emit();
}

export function clearRuntime() {
  entries.clear();
  for (const key of [...previews.keys()]) dropPreview(key);
  emit();
}

// ---------------------------------------------------------------------------
// Preview ringan (thumbnail katalog): hanya FontFace, TANPA X-Ray/glyph.
// - satu face per binary_key, nama family unik `inv-pv-<key>` (tidak bentrok antar item),
// - dedupe: file yang sama tidak pernah dimuat dua kali (cache + inflight),
// - antrean dengan batas paralel agar grid besar tidak membanjiri IndexedDB/Storage,
// - runtime penuh (Inspector) yang sudah ada dipakai ulang lebih dulu.
// Status: 'loading' | 'ready' | 'error' | 'missing' (tidak ada file).
// ---------------------------------------------------------------------------
const previews = new Map(); // binaryKey -> { status, cssFamily, face }
const PREVIEW_CONCURRENCY = 3;
const queue = [];
let active = 0;

const previewFamily = (key) => `inv-pv-${String(key).replace(/[^a-zA-Z0-9_-]/g, '_')}`;

function setPreview(key, value) {
  previews.set(key, value);
  emit();
}

function dropPreview(key) {
  const p = previews.get(key);
  if (!p) return;
  previews.delete(key);
  if (p.face && typeof document !== 'undefined') {
    try {
      document.fonts.delete(p.face);
    } catch {
      /* abaikan */
    }
  }
}

function pump() {
  while (active < PREVIEW_CONCURRENCY && queue.length) {
    const job = queue.shift();
    active += 1;
    job().finally(() => {
      active -= 1;
      pump();
    });
  }
}

async function loadPreview(key) {
  // Inspector mungkin sudah memuat file ini sementara job menunggu antrean.
  if (entries.get(key)?.cssFamily) return previews.delete(key), emit();
  try {
    let stored = await fontBinaryStore.get(key);
    if (!stored?.buffer) {
      stored = await fetchFontBinary(key);
      if (stored?.buffer) await fontBinaryStore.put(key, { ...stored, buffer: stored.buffer.slice(0) });
    }
    if (!stored?.buffer) return setPreview(key, { status: 'missing', cssFamily: null, face: null });
    if (typeof FontFace === 'undefined') return setPreview(key, { status: 'error', cssFamily: null, face: null });
    const cssFamily = previewFamily(key);
    const face = new FontFace(cssFamily, stored.buffer);
    await face.load();
    // Bisa saja di-drop (hapus/unggah ulang) selama load — jangan daftarkan face basi.
    if (previews.get(key)?.status !== 'loading') return;
    document.fonts.add(face);
    setPreview(key, { status: 'ready', cssFamily, face });
  } catch {
    if (previews.get(key)?.status === 'loading') setPreview(key, { status: 'error', cssFamily: null, face: null });
  }
}

/** Snapshot stabil untuk useSyncExternalStore. */
const RUNTIME_READY = new Map(); // cssFamily -> objek snapshot stabil
export function getPreview(key) {
  if (!key) return null;
  const rt = entries.get(key);
  if (rt?.cssFamily) {
    let snap = RUNTIME_READY.get(rt.cssFamily);
    if (!snap) RUNTIME_READY.set(rt.cssFamily, (snap = { status: 'ready', cssFamily: rt.cssFamily }));
    return snap;
  }
  return previews.get(key) ?? null;
}

/** Minta face preview untuk binary_key (idempoten; aman dipanggil berulang). */
export function requestPreview(key) {
  if (!key || entries.get(key)?.cssFamily || previews.has(key)) return;
  previews.set(key, { status: 'loading', cssFamily: null, face: null });
  queue.push(() => loadPreview(key));
  emit();
  pump();
}
