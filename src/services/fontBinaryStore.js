/**
 * fontBinaryStore — menyimpan file font asli (ArrayBuffer) di IndexedDB
 * agar specimen & X-Ray tetap tersedia setelah reload. localStorage tidak
 * cocok untuk biner (batas ~5 MB, harus base64).
 *
 * Fase 2: ganti dengan object storage tim (S3/Supabase Storage) — API sama.
 */
const DB_NAME = 'inviline-font-binaries';
const STORE = 'files';

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB tidak tersedia'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result instanceof IDBRequest ? result.result : result);
    t.onerror = () => reject(t.error);
  });
}

export const fontBinaryStore = {
  /** @param {string} fontId  @param {{buffer: ArrayBuffer, fileName: string, format: string}} entry */
  put(fontId, entry) {
    return tx('readwrite', (s) => s.put(entry, fontId)).catch(() => null);
  },
  get(fontId) {
    return tx('readonly', (s) => s.get(fontId)).catch(() => null);
  },
  remove(fontId) {
    return tx('readwrite', (s) => s.delete(fontId)).catch(() => null);
  },
  clear() {
    return tx('readwrite', (s) => s.clear()).catch(() => null);
  },
};
