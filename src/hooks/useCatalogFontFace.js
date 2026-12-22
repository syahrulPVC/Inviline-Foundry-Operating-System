/**
 * useCatalogFontFace — face ringan untuk kartu /f/catalog (tanpa X-Ray/glyph).
 *
 * - Teks SELALU dirender: `fontFamily` = stack sistem sampai face benar-benar siap, dan tetap
 *   stack sistem bila file ditolak browser (OTS parsing error), timeout, atau tidak ada.
 * - Lazy: file baru diminta saat kartu berada ≤ 240px dari area gulir.
 * - Cache per `${familyName}::${url}`: file yang sama tidak dimuat/diperingatkan dua kali.
 * - Kegagalan dicatat ke registry (getCatalogFontFailures(), juga
 *   `window.__invilineFontFailures()` di konsol) dan console.warn berisi kode & id font.
 *
 * `url` = URL biasa (http/blob/data) atau hasil catalogFontUrl() untuk file di
 * IndexedDB / Supabase Storage (bucket privat, jadi tidak punya URL publik).
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { getRuntime, loadFontBinary, onBinaryDropped } from '../services/fontRuntime.js';

export const CATALOG_FALLBACK = 'ui-sans-serif, system-ui, "Helvetica Neue", Arial, sans-serif';
export const FONT_TIMEOUT_MS = 6000;
const ROOT_MARGIN = '240px';
const CONCURRENCY = 3; // grid besar tidak membanjiri IndexedDB/Storage
const SCHEME = 'foundry-font:';

/** URL internal untuk file milik sebuah style; versi rilis ikut agar unggah ulang membuat kunci cache baru. */
export function catalogFontUrl(style) {
  if (!style?.binary_key) return null;
  return `${SCHEME}${encodeURIComponent(style.binary_key)}?v=${encodeURIComponent(style.latest_release_id ?? '')}`;
}

const binaryKeyOf = (url) => (url.startsWith(SCHEME) ? decodeURIComponent(url.slice(SCHEME.length).split('?')[0]) : null);

// ---------------------------------------------------------------------------
// Cache + registry kegagalan
// ---------------------------------------------------------------------------
/** cacheKey -> { status: 'loading'|'ready'|'error', cssFamily, reason, face, url } */
const cache = new Map();
/** cacheKey -> { code, font_id, family, url, reason, message, at } */
const failures = new Map();
const listeners = new Set();
const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = () => listeners.forEach((fn) => fn());

export const getCatalogFontFailures = () => [...failures.values()];
if (typeof window !== 'undefined') window.__invilineFontFailures = getCatalogFontFailures;

function drop(cacheKey) {
  const face = cache.get(cacheKey)?.face;
  if (face) document.fonts.delete(face);
  cache.delete(cacheKey);
  failures.delete(cacheKey);
}

// File dihapus / diunggah ulang (key) atau workspace direset (null).
onBinaryDropped((key) => {
  for (const [cacheKey, entry] of [...cache]) if (key === null || binaryKeyOf(entry.url) === key) drop(cacheKey);
  emit();
});

// ---------------------------------------------------------------------------
// Pemuatan
// ---------------------------------------------------------------------------
const fail = (reason, message) => Object.assign(new Error(message), { reason });

let seq = 0;
async function loadFace(url) {
  const binaryKey = binaryKeyOf(url);
  // Inspector sudah mendaftarkan file ini → pakai ulang.
  const shared = getRuntime(binaryKey)?.cssFamily;
  if (shared) return { cssFamily: shared, face: null };
  if (typeof FontFace === 'undefined') throw fail('UNSUPPORTED', 'FontFace API not available');

  let buffer;
  if (binaryKey) {
    buffer = (await loadFontBinary(binaryKey))?.buffer;
    if (!buffer) throw fail('MISSING', 'Font file not found in IndexedDB or cloud storage');
  } else {
    const res = await fetch(url).catch((e) => Promise.reject(fail('NETWORK', e.message)));
    if (!res.ok) throw fail('NETWORK', `HTTP ${res.status}`);
    buffer = await res.arrayBuffer();
  }
  // Nama unik per face: nama asli bisa bentrok dengan font UI (mis. "Inter").
  const cssFamily = `inv-cat-${++seq}`;
  const face = new FontFace(cssFamily, buffer);
  await face.load().catch((e) => Promise.reject(fail('OTS', e.message)));
  return { cssFamily, face };
}

function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(fail('TIMEOUT', `Not ready after ${FONT_TIMEOUT_MS} ms`)), FONT_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function run(cacheKey, initial, meta) {
  if (cache.get(cacheKey) !== initial) return; // di-drop selama antre
  let current = initial;
  const set = (patch) => {
    current = { ...current, ...patch };
    cache.set(cacheKey, current);
    emit();
  };
  const succeed = ({ cssFamily, face }) => {
    if (cache.get(cacheKey) !== current) return; // di-drop selama memuat — face basi tidak didaftarkan
    if (face) document.fonts.add(face);
    failures.delete(cacheKey);
    set({ status: 'ready', reason: null, cssFamily, face });
  };

  const loading = loadFace(initial.url);
  try {
    succeed(await withTimeout(loading));
  } catch (e) {
    if (cache.get(cacheKey) !== current) return;
    const reason = e.reason ?? 'UNKNOWN';
    const failure = { code: meta.code, font_id: meta.fontId, family: meta.familyName, url: initial.url, reason, message: e.message, at: new Date().toISOString() };
    failures.set(cacheKey, failure);
    console.warn(`[catalog-font] ${meta.code} (${meta.fontId}) → system fallback · ${reason}: ${e.message}`, failure);
    set({ status: 'error', reason });
    // Jaringan lambat: bila file akhirnya tiba setelah batas waktu, fallback diganti font asli.
    if (reason === 'TIMEOUT') loading.then(succeed, () => {});
  }
}

const queue = [];
let active = 0;
function pump() {
  while (active < CONCURRENCY && queue.length) {
    active += 1;
    queue.shift()().finally(() => {
      active -= 1;
      pump();
    });
  }
}

function request(cacheKey, url, meta) {
  if (cache.has(cacheKey)) return;
  const entry = { status: 'loading', cssFamily: null, reason: null, face: null, url };
  cache.set(cacheKey, entry);
  queue.push(() => run(cacheKey, entry, meta));
  emit();
  pump();
}

/** rootMargin hanya memperluas `root`; halaman bergulir di <main>, bukan di viewport. */
function scrollParent(el) {
  for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------
/**
 * @param {{ familyName: string, url: string|null, code: string, fontId: string }} font
 * @returns {{ ref: (el: Element|null) => void, status: 'none'|'idle'|'loading'|'ready'|'error', reason: string|null, fontFamily: string }}
 */
export function useCatalogFontFace({ familyName, url, code, fontId }) {
  const cacheKey = url ? `${familyName}::${url}` : null;
  const entry = useSyncExternalStore(subscribe, useCallback(() => cache.get(cacheKey) ?? null, [cacheKey]));
  const [el, setEl] = useState(null);
  const pending = !!cacheKey && !entry;

  useEffect(() => {
    if (!pending || !el) return;
    const load = () => request(cacheKey, url, { familyName, code, fontId });
    if (typeof IntersectionObserver === 'undefined') return load();
    const io = new IntersectionObserver((items) => items.some((i) => i.isIntersecting) && load(), {
      root: scrollParent(el),
      rootMargin: ROOT_MARGIN,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [pending, el, cacheKey, url, familyName, code, fontId]);

  return {
    ref: setEl,
    status: !cacheKey ? 'none' : entry?.status ?? 'idle',
    reason: entry?.reason ?? null,
    fontFamily: entry?.status === 'ready' ? `"${entry.cssFamily}", ${CATALOG_FALLBACK}` : CATALOG_FALLBACK,
  };
}
