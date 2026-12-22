/**
 * fontRuntime — status sesi untuk style yang punya file asli:
 *  - mendaftarkan FontFace agar specimen memakai font sungguhan,
 *  - menyimpan hasil X-Ray lengkap (termasuk path glyph) di memori.
 * Kunci = `binary_key` style (kunci file di IndexedDB; salinan cloud di Supabase Storage bila dikonfigurasi). Path glyph tidak
 * dipersist; setelah reload, file diambil dari IndexedDB lalu di-X-Ray
 * ulang (deterministik).
 */
import storage from './storageService.js';
import { fontBinaryStore } from './fontBinaryStore.js';
import { xrayBuffer } from './xrayClient.js';
import { fetchFontBinary } from '../lib/foundryStorage.js';
import { checkFontBuffer, fontError, isStaleCopy, specimenMetrics, splitBinaryKey } from '../lib/fontBinary.js';

const entries = new Map(); // binaryKey -> { cssFamily, faceError, summary, glyphs, fileName }
const inflight = new Map();
const listeners = new Set();

const emit = () => listeners.forEach((fn) => fn());
export const subscribeRuntime = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const getRuntime = (key) => (key ? entries.get(key) ?? null : null);

let faceSeq = 0;
async function registerFace(key, buffer, metrics) {
  faceSeq += 1;
  const cssFamily = `inv-${String(key).replace(/[^a-zA-Z0-9]/g, '')}-${faceSeq}`;
  if (typeof FontFace === 'undefined') return { cssFamily: null, faceError: null };
  try {
    const face = new FontFace(cssFamily, buffer.slice(0), specimenMetrics(metrics));
    await face.load();
    document.fonts.add(face);
    return { cssFamily, faceError: null };
  } catch (e) {
    return { cssFamily: null, faceError: e.message }; // browser menolak file — specimen pakai fallback, X-Ray tetap jalan
  }
}

/** File sebuah key diganti/dihapus (`key`) atau semuanya direset (`null`) — cache turunan harus dibuang. */
const dropListeners = new Set();
export const onBinaryDropped = (fn) => (dropListeners.add(fn), () => dropListeners.delete(fn));
const notifyDropped = (key) => dropListeners.forEach((fn) => fn(key));

/** Rilis hasil upload untuk style pemilik key, terbaru dulu. */
function uploadsOf(key) {
  const id = splitBinaryKey(key);
  if (!id) return [];
  return storage
    .list('font_releases_and_xray', (r) => r.source === 'UPLOAD' && r.font_id === id.fontId && r.style_id === id.styleId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/**
 * File font dari IndexedDB, atau Supabase Storage bila salinan lokal kosong, rusak, atau tertinggal.
 * Salinan lokal hanya ditimpa oleh file cloud yang lolos pemeriksaan dan cocok dengan rilis terakhir.
 * @returns {Promise<{ buffer: ArrayBuffer, fileName: string, source: 'local'|'cloud' }>}
 * @throws error dengan `reason`: MISSING | STORAGE | EMPTY_FILE | NOT_A_FONT
 */
export async function loadFontBinary(key) {
  const local = await fontBinaryStore.get(key);
  const localIssue = local ? checkFontBuffer(local.buffer) : null;
  const usable = local && !localIssue ? { ...local, source: 'local' } : null;
  const releases = uploadsOf(key);
  if (usable && !isStaleCopy(usable, releases)) return usable;

  let cloud = null;
  let cloudError = null;
  try {
    cloud = await fetchFontBinary(key);
  } catch (e) {
    cloudError = e;
  }
  const cloudIssue = cloud ? checkFontBuffer(cloud.buffer) : null;
  if (cloud && !cloudIssue) {
    const [latest] = releases;
    const current = !latest || latest.file_size == null || Number(latest.file_size) === cloud.buffer.byteLength;
    if (current || !usable) {
      await fontBinaryStore.put(key, { ...cloud, releaseId: current ? latest?.id : undefined, buffer: cloud.buffer.slice(0) });
      return { ...cloud, source: 'cloud' };
    }
  }
  if (usable) return usable; // cloud tidak tersedia / belum berisi rilis terakhir

  if (cloudIssue) throw fontError(cloudIssue, `Invalid file in storage bucket: ${cloud.fileName}`, { source: 'cloud', file_name: cloud.fileName, bytes: cloud.buffer.byteLength });
  if (cloudError) throw fontError('STORAGE', `Storage read failed: ${cloudError.code ?? cloudError.message}`, { source: 'cloud' });
  if (localIssue) throw fontError(localIssue, 'Invalid file in IndexedDB and no copy in storage bucket', { source: 'local', file_name: local.fileName, bytes: local.buffer?.byteLength ?? 0 });
  throw fontError('MISSING', 'Font file not found in IndexedDB or storage bucket');
}

/** Dipanggil pipeline setelah upload. */
export function attachRuntime(key, buffer, report, fileName) {
  notifyDropped(key);
  return register(key, buffer, report, fileName);
}

async function register(key, buffer, report, fileName) {
  const face = await registerFace(key, buffer, report.summary.metrics);
  entries.set(key, { ...face, summary: report.summary, glyphs: report.glyphs, fileName });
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
