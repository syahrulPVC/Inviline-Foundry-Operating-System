/**
 * useCatalogFontFace — face ringan untuk kartu /f/catalog (tanpa X-Ray/glyph).
 *
 * - Teks SELALU dirender: `fontFamily` = stack sistem sampai face benar-benar siap, dan tetap
 *   stack sistem bila file ditolak browser (OTS parsing error), timeout, rusak, tidak ada, atau
 *   glyph untuk nama font-nya kosong. Metrik vertikal file diabaikan (lihat THUMB_METRICS).
 * - Lazy: file baru diminta saat kartu berada ≤ 240px dari area gulir.
 * - Cache per `${familyName}::${url}`: file yang sama tidak dimuat/diperingatkan dua kali.
 * - Kegagalan dicatat ke registry (getCatalogFontFailures(), juga
 *   `window.__invilineFontFailures()` di konsol) dan console.warn berisi kode & id font.
 *
 * `url` = URL biasa (http/blob/data) atau hasil catalogFontUrl() (lib/fontBinary.js) untuk file di
 * IndexedDB / Supabase Storage (bucket privat, jadi tidak punya URL publik).
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { getRuntime, loadFontBinary, onBinaryDropped } from '../services/fontRuntime.js';
import { THUMB_METRICS, binaryKeyOf, catalogFontUrl, checkFontBuffer, fontError } from '../lib/fontBinary.js';

export const UI_FALLBACK_FONT = 'ui-sans-serif, system-ui, "Helvetica Neue", Arial, sans-serif';
export const FONT_TIMEOUT_MS = 6000;
const ROOT_MARGIN = '240px';
const CONCURRENCY = 3; // grid besar tidak membanjiri IndexedDB/Storage

// ---------------------------------------------------------------------------
// Cache + registry kegagalan
// ---------------------------------------------------------------------------
/** cacheKey -> { status: 'loading'|'ready'|'error', cssFamily, reason, face, url } */
const cache = new Map();
/** cacheKey -> { code, font_id, family, url, reason, message, at, source?, file_name?, bytes? } */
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
  const prefix = key === null ? '' : catalogFontUrl({ binary_key: key });
  for (const [cacheKey, entry] of [...cache]) if (entry.url.startsWith(prefix)) drop(cacheKey);
  emit();
});

// ---------------------------------------------------------------------------
// Pemuatan
// ---------------------------------------------------------------------------
/** Setiap huruf nama punya kontur? Glyph kosong di file membuat teks tak terlihat tanpa error apa pun. */
function hasInk(cssFamily, text) {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return true;
  ctx.font = `48px "${cssFamily}", ${UI_FALLBACK_FONT}`;
  return [...text.replace(/[\s\p{C}\p{M}]/gu, '')].every((ch) => {
    const m = ctx.measureText(ch);
    return m.actualBoundingBoxAscent + m.actualBoundingBoxDescent > 0;
  });
}

let seq = 0;
async function loadFace(url) {
  const binaryKey = binaryKeyOf(url);
  // Inspector sudah memuat file ini → pakai ulang hasilnya, termasuk bila browser menolaknya.
  const shared = getRuntime(binaryKey);
  if (shared?.cssFamily) return { cssFamily: shared.cssFamily, face: null };
  if (shared?.faceError) throw fontError('OTS', shared.faceError, { file_name: shared.fileName });
  if (typeof FontFace === 'undefined') throw fontError('UNSUPPORTED', 'FontFace API not available');

  let file;
  if (binaryKey) {
    file = await loadFontBinary(binaryKey);
  } else {
    const res = await fetch(url).catch((e) => Promise.reject(fontError('NETWORK', e.message)));
    if (!res.ok) throw fontError('NETWORK', `HTTP ${res.status}`);
    file = { buffer: await res.arrayBuffer(), source: 'url' };
    const issue = checkFontBuffer(file.buffer);
    if (issue) throw fontError(issue, 'Response is not a font file', { source: 'url', bytes: file.buffer.byteLength });
  }
  // Nama unik per face: nama asli bisa bentrok dengan font UI (mis. "Inter").
  const cssFamily = `inv-cat-${++seq}`;
  const info = { source: file.source, file_name: file.fileName, bytes: file.buffer.byteLength };
  const face = new FontFace(cssFamily, file.buffer, THUMB_METRICS);
  await face.load().catch((e) => Promise.reject(fontError('OTS', e.message, info)));
  return { cssFamily, face, info };
}

function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(fontError('TIMEOUT', `Not ready after ${FONT_TIMEOUT_MS} ms`)), FONT_TIMEOUT_MS);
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
  const succeed = ({ cssFamily, face, info }) => {
    if (cache.get(cacheKey) !== current) return; // di-drop selama memuat — face basi tidak didaftarkan
    if (face) document.fonts.add(face);
    if (!hasInk(cssFamily, meta.text)) {
      if (face) document.fonts.delete(face);
      throw fontError('BLANK_GLYPHS', `Empty glyph(s) in "${meta.text}"`, info);
    }
    failures.delete(cacheKey);
    set({ status: 'ready', reason: null, cssFamily, face });
  };

  const giveUp = (e) => {
    if (cache.get(cacheKey) !== current) return;
    const reason = e.reason ?? 'UNKNOWN';
    const failure = { code: meta.code, font_id: meta.fontId, family: meta.familyName, url: initial.url, reason, message: e.message, at: new Date().toISOString(), ...e.info };
    failures.set(cacheKey, failure);
    console.warn(`[catalog-font] ${meta.code} (${meta.fontId}) → system fallback · ${reason}: ${e.message}`, failure);
    set({ status: 'error', reason });
  };

  const loading = loadFace(initial.url);
  try {
    succeed(await withTimeout(loading));
  } catch (e) {
    giveUp(e);
    // File yang tiba setelah batas waktu tetap dipakai; bila ternyata rusak, alasannya diperbarui.
    if (e.reason === 'TIMEOUT') loading.then(succeed).catch(giveUp);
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
 * @param {{ familyName: string, url: string|null, code: string, fontId: string, text: string }} font  `text` = teks yang akan dirender
 * @returns {{ ref: (el: Element|null) => void, status: 'none'|'idle'|'loading'|'ready'|'error', reason: string|null, fontFamily: string }}
 */
export function useCatalogFontFace({ familyName, url, code, fontId, text }) {
  const cacheKey = url ? `${familyName}::${url}` : null;
  const entry = useSyncExternalStore(subscribe, useCallback(() => cache.get(cacheKey) ?? null, [cacheKey]));
  const [el, setEl] = useState(null);
  const pending = !!cacheKey && !entry;

  useEffect(() => {
    if (!pending || !el) return;
    const load = () => request(cacheKey, url, { familyName, code, fontId, text });
    if (typeof IntersectionObserver === 'undefined') return load();
    const io = new IntersectionObserver((items) => items.some((i) => i.isIntersecting) && load(), {
      root: scrollParent(el),
      rootMargin: ROOT_MARGIN,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [pending, el, cacheKey, url, familyName, code, fontId, text]);

  return {
    ref: setEl,
    status: !cacheKey ? 'none' : entry?.status ?? 'idle',
    reason: entry?.reason ?? null,
    fontFamily: entry?.status === 'ready' ? `"${entry.cssFamily}", ${UI_FALLBACK_FONT}` : UI_FALLBACK_FONT,
  };
}
