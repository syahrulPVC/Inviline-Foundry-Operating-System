/**
 * xrayClient — menjalankan fontXrayWorker di Web Worker (tidak membekukan UI).
 * Bila Worker tidak tersedia, fallback ke pemanggilan langsung di main thread.
 */
let worker = null;
let seq = 0;
const pending = new Map();

function getWorker() {
  if (worker || typeof Worker === 'undefined') return worker;
  try {
    worker = new Worker(new URL('../workers/fontXrayWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const p = pending.get(data.id);
      if (!p) return;
      pending.delete(data.id);
      if (data.ok) p.resolve(data.report);
      else p.reject(Object.assign(new Error(data.error.message), { code: data.error.code, params: data.error.params ?? {} }));
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(`Worker X-Ray gagal: ${e.message ?? 'unknown'}`));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

/**
 * @param {ArrayBuffer} buffer  (disalin; buffer asli tetap bisa dipakai pemanggil)
 * @param {string} fileName
 * @returns {Promise<{summary: object, glyphs: object[]}>}
 */
export async function xrayBuffer(buffer, fileName) {
  const w = getWorker();
  if (!w) {
    const { runFontXray } = await import('../workers/fontXrayWorker.js');
    return runFontXray(buffer.slice(0), fileName);
  }
  const id = ++seq;
  const copy = buffer.slice(0);
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, buffer: copy, fileName }, [copy]);
  });
}
