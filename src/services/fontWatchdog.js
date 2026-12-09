/**
 * fontWatchdog — mesin "Polisi Font" (Font Watchdog: Similarity & Forensics).
 *
 * Semua berjalan lokal di browser:
 *  1. Indeks sidik jari internal: setiap style katalog yang punya file asli
 *     dirender (A–Z, a–z, 0–9) di canvas tersembunyi → grid bitmap 16×16 per
 *     glyph + metrik hasil render (x-height, cap, ascender, descender, lebar).
 *     Font katalog tanpa file memakai render pengganti kategori (keyakinan
 *     rendah). Hasil di-cache di memori + localStorage (bukan storageService,
 *     sehingga tidak ikut backup JSON).
 *  2. Mode A: sidik jari file font eksternal dibandingkan ke indeks.
 *  3. Mode B: profil visual area teks dari gambar dibandingkan ke render
 *     teks yang sama dengan setiap font katalog (estimasi).
 *
 * Modul ini tidak mengubah data katalog; ia hanya membaca storageService dan
 * fontRuntime. Teks UI dikembalikan sebagai kode + params (diterjemahkan di UI).
 */
import storage from './storageService.js';
import { ensureRuntime } from './fontRuntime.js';
import { categoryFallback } from '../components/ui.jsx';
import { guessCategoryFromName, presetCategory } from '../data/categories.js';

export const WATCHDOG_ENGINE = 'wd-1';
export const SAMPLE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const KEY_LETTERS = 'aegkRGQMWy';
export const THRESHOLDS = { review: 45, high: 75 };

const GRID = 16;
const RENDER_PX = 96;
const CANVAS_W = 240;
const CANVAS_H = 200;
const BASELINE = 140;
const ORIGIN_X = 60;
const CACHE_KEY = 'inviline-watchdog-fp-v1';
const CACHE_MAX = 80;

// ---------------------------------------------------------------------------
// Utilitas
// ---------------------------------------------------------------------------
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
const expSim = (diff, tol) => Math.exp(-Math.abs(diff) / tol);
const ratioSim = (a, b, tol) => (a > 0 && b > 0 ? Math.exp(-Math.abs(Math.log(a / b)) / tol) : null);
const yieldUi = () => new Promise((r) => setTimeout(r, 0));

let sharedCanvas = null;
function getCtx(w = CANVAS_W, h = CANVAS_H) {
  if (!sharedCanvas) sharedCanvas = document.createElement('canvas');
  if (sharedCanvas.width !== w) sharedCanvas.width = w;
  if (sharedCanvas.height !== h) sharedCanvas.height = h;
  return sharedCanvas.getContext('2d', { willReadFrequently: true });
}

const toB64 = (u8) => {
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
};
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const quoteFamily = (family) => `"${String(family).replace(/"/g, '')}"`;

/** Tunggu FontFace siap dipakai canvas. */
export async function ensureFontLoaded(cssFont) {
  if (typeof document === 'undefined' || !document.fonts?.load) return;
  try {
    await document.fonts.load(`${RENDER_PX}px ${cssFont}`, 'AaHx09');
  } catch {
    /* fallback font akan dipakai */
  }
}

// ---------------------------------------------------------------------------
// 1. Sidik jari glyph
// ---------------------------------------------------------------------------
function inkBox(data, w, h, alphaMin = 24) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > alphaMin) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

function renderGlyph(ctx, cssFont, ch) {
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.font = `${RENDER_PX}px ${cssFont}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#000';
  ctx.fillText(ch, ORIGIN_X, BASELINE);
  const adv = ctx.measureText(ch).width / RENDER_PX;
  const { data } = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
  const box = inkBox(data, CANVAS_W, CANVAS_H);
  if (!box) return null;
  const bw = box.x1 - box.x0 + 1;
  const bh = box.y1 - box.y0 + 1;
  const grid = new Uint8Array(GRID * GRID);
  let ink = 0;
  for (let gy = 0; gy < GRID; gy++) {
    const sy0 = box.y0 + Math.floor((gy * bh) / GRID);
    const sy1 = Math.max(sy0 + 1, box.y0 + Math.floor(((gy + 1) * bh) / GRID));
    for (let gx = 0; gx < GRID; gx++) {
      const sx0 = box.x0 + Math.floor((gx * bw) / GRID);
      const sx1 = Math.max(sx0 + 1, box.x0 + Math.floor(((gx + 1) * bw) / GRID));
      let sum = 0;
      for (let y = sy0; y < sy1; y++) for (let x = sx0; x < sx1; x++) sum += data[(y * CANVAS_W + x) * 4 + 3];
      const v = sum / ((sy1 - sy0) * (sx1 - sx0));
      grid[gy * GRID + gx] = Math.round(v);
      ink += v;
    }
  }
  return {
    grid,
    aspect: bw / bh,
    adv,
    top: (BASELINE - box.y0) / RENDER_PX, // tinggi di atas baseline (em)
    bottom: (box.y1 + 1 - BASELINE) / RENDER_PX, // kedalaman di bawah baseline (em)
    density: ink / (GRID * GRID * 255),
  };
}

/**
 * Sidik jari visual/struktural sebuah font (FontFace terdaftar atau stack fallback).
 * @param {string} cssFont  nilai CSS font-family
 * @param {Set<string>|null} available  karakter yang benar-benar ada di font (null = anggap semua)
 */
export async function fingerprintFont(cssFont, available = null) {
  await ensureFontLoaded(cssFont);
  const ctx = getCtx();
  const chars = {};
  let n = 0;
  for (const ch of SAMPLE_CHARS) {
    if (available && !available.has(ch)) continue;
    const g = renderGlyph(ctx, cssFont, ch);
    if (g) chars[ch] = g;
    if (++n % 16 === 0) await yieldUi();
  }
  const pick = (ch, k) => chars[ch]?.[k] ?? null;
  const advOf = (set) => mean([...set].map((c) => chars[c]?.adv).filter((v) => v > 0)) ?? null;
  const densOf = mean(Object.values(chars).map((g) => g.density));
  const metrics = {
    x_height: pick('x', 'top') ?? pick('z', 'top'),
    cap_height: pick('H', 'top') ?? pick('E', 'top'),
    ascender: pick('d', 'top') ?? pick('h', 'top') ?? pick('l', 'top'),
    descender: pick('p', 'bottom') ?? pick('g', 'bottom') ?? pick('q', 'bottom'),
    width_lower: advOf('abcdefghijklmnopqrstuvwxyz'),
    width_upper: advOf('ABCDEFGHIJKLMNOPQRSTUVWXYZ'),
    width_digits: advOf('0123456789'),
    density: densOf,
  };
  metrics.xh_cap = metrics.x_height && metrics.cap_height ? metrics.x_height / metrics.cap_height : null;
  // Rasio lebar/tinggi rata-rata glyph (bbox)
  metrics.aspect_avg = mean(Object.values(chars).map((g) => g.aspect));
  return { v: WATCHDOG_ENGINE, chars, metrics, glyphs: Object.keys(chars).length };
}

function serializeFp(fp) {
  const chars = {};
  for (const [ch, g] of Object.entries(fp.chars)) chars[ch] = { ...g, grid: toB64(g.grid) };
  return { ...fp, chars };
}
function deserializeFp(raw) {
  const chars = {};
  for (const [ch, g] of Object.entries(raw.chars ?? {})) chars[ch] = { ...g, grid: fromB64(g.grid) };
  return { ...raw, chars };
}

// ---------------------------------------------------------------------------
// 2. Cache (memori + localStorage)
// ---------------------------------------------------------------------------
const memCache = new Map();

function readDiskCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
function writeDiskCache(obj) {
  const entries = Object.entries(obj).sort((a, b) => (b[1].t ?? 0) - (a[1].t ?? 0));
  let keep = entries.slice(0, CACHE_MAX);
  // Bila kuota penuh, kurangi separuh sampai muat.
  while (keep.length) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(keep)));
      return;
    } catch {
      keep = keep.slice(0, Math.floor(keep.length / 2));
    }
  }
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    /* abaikan */
  }
}

function cacheGet(key) {
  if (memCache.has(key)) return memCache.get(key);
  const raw = readDiskCache()[key];
  if (!raw?.fp || raw.fp.v !== WATCHDOG_ENGINE) return null;
  const fp = deserializeFp(raw.fp);
  memCache.set(key, fp);
  return fp;
}
function cachePut(key, fp) {
  memCache.set(key, fp);
  const disk = readDiskCache();
  disk[key] = { t: Date.now(), fp: serializeFp(fp) };
  writeDiskCache(disk);
}

export function clearWatchdogCache() {
  memCache.clear();
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    /* abaikan */
  }
}

export function cacheStats() {
  const raw = (() => {
    try {
      return localStorage.getItem(CACHE_KEY) ?? '';
    } catch {
      return '';
    }
  })();
  return { entries: Object.keys(readDiskCache()).length, bytes: raw.length };
}

// ---------------------------------------------------------------------------
// 3. Indeks katalog (store eksternal untuk useSyncExternalStore)
// ---------------------------------------------------------------------------
let indexState = { status: 'IDLE', progress: 0, total: 0, entries: [], builtAt: null, stale: false };
const listeners = new Set();
const setIndex = (patch) => {
  indexState = { ...indexState, ...patch };
  listeners.forEach((fn) => fn());
};
export const subscribeIndex = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const getIndex = () => indexState;

// Katalog berubah → tandai indeks basi (dibangun ulang saat dibutuhkan).
storage.subscribe((entity) => {
  if (entity === 'fonts' && indexState.status === 'READY') setIndex({ stale: true });
});

/** Daftar target pembanding dari katalog: satu per style ber-file, atau satu proxy per font. */
export function catalogTargets() {
  const out = [];
  for (const font of storage.list('fonts')) {
    const styles = font.styles ?? [];
    const withFile = styles.filter((s) => s.binary_key);
    if (withFile.length) {
      for (const s of withFile) out.push({ id: `${font.id}:${s.id}`, font, style: s, source: 'FILE', key: s.binary_key });
    } else {
      const s = styles.find((x) => /regular|book|normal/i.test(x.name)) ?? styles[0] ?? null;
      out.push({ id: `${font.id}:proxy`, font, style: s, source: 'PROXY', key: null });
    }
  }
  return out.sort((a, b) => a.font.tracking_code.localeCompare(b.font.tracking_code) || (a.style?.name ?? '').localeCompare(b.style?.name ?? ''));
}

async function buildEntry(target, { force = false } = {}) {
  let runtime = null;
  if (target.source === 'FILE') runtime = await ensureRuntime(target.key);
  const fileOk = Boolean(runtime?.cssFamily);
  const source = fileOk ? 'FILE' : 'PROXY';
  const weight = target.style?.weight ?? 400;
  const italic = Boolean(target.style?.italic);
  const cssFont = fileOk ? quoteFamily(runtime.cssFamily) : categoryFallback(target.font.category);
  const cacheKey = fileOk ? `file:${target.key}` : `proxy:${presetCategory(target.font.category) ?? 'custom'}`;
  let fp = force ? null : cacheGet(cacheKey);
  let cached = Boolean(fp);
  if (!fp) {
    const available = fileOk ? new Set((runtime.glyphs ?? []).map((g) => g.char).filter(Boolean)) : null;
    fp = await fingerprintFont(cssFont, available && available.size ? available : null);
    cachePut(cacheKey, fp);
    cached = false;
  }
  return {
    id: target.id,
    font_id: target.font.id,
    tracking_code: target.font.tracking_code,
    name: target.font.name,
    family_name: target.font.family_name ?? runtime?.summary?.metadata?.family ?? null,
    style_name: target.style?.name ?? null,
    category: target.font.category,
    designer: target.font.designer ?? '',
    weight,
    italic,
    source,
    cached,
    cssFont,
    xray_metrics: runtime?.summary?.metrics ?? null,
    fp,
  };
}

let building = null;
/** Bangun (atau segarkan) indeks sidik jari internal. */
export function buildCatalogIndex({ force = false } = {}) {
  if (building) return building;
  if (force) clearWatchdogCache();
  const targets = catalogTargets();
  setIndex({ status: 'BUILDING', progress: 0, total: targets.length, stale: false, error: null });
  building = (async () => {
    const entries = [];
    for (let i = 0; i < targets.length; i++) {
      try {
        entries.push(await buildEntry(targets[i], { force }));
      } catch {
        /* lewati target yang gagal dirender */
      }
      setIndex({ progress: i + 1 });
      await yieldUi();
    }
    setIndex({ status: 'READY', entries, builtAt: new Date().toISOString() });
    return entries;
  })().finally(() => {
    building = null;
  });
  return building;
}

/** Pastikan indeks siap & tidak basi. */
export async function ensureCatalogIndex() {
  if (indexState.status === 'READY' && !indexState.stale) return indexState.entries;
  return buildCatalogIndex();
}

// ---------------------------------------------------------------------------
// 4. Mode A — perbandingan file font
// ---------------------------------------------------------------------------
function glyphSim(a, b) {
  let mn = 0, mx = 0;
  for (let i = 0; i < a.grid.length; i++) {
    const x = a.grid[i], y = b.grid[i];
    mn += x < y ? x : y;
    mx += x > y ? x : y;
  }
  const shape = mx ? mn / mx : 1;
  const aspect = ratioSim(a.aspect, b.aspect, 0.25) ?? 0;
  const adv = ratioSim(a.adv, b.adv, 0.2) ?? aspect;
  return 0.7 * shape + 0.15 * aspect + 0.15 * adv;
}

/** Kalibrasi skor mentah → persen (batas bawah = kemiripan dua font yang jelas berbeda). */
const calibrate = (raw, floor, ceil) => clamp01((raw - floor) / (ceil - floor));

function normName(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/\b(regular|bold|italic|light|medium|thin|black|heavy|font|typeface|pro|std|demo|free|personal use|otf|ttf)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
export function nameSimilarity(a, b) {
  const na = normName(a), nb = normName(b);
  if (!na || !nb) return 0;
  const ta = new Set(na.split(' ')), tb = new Set(nb.split(' '));
  const inter = [...ta].filter((x) => tb.has(x)).length;
  const jac = inter / new Set([...ta, ...tb]).size;
  const ca = na.replace(/ /g, ''), cb = nb.replace(/ /g, '');
  const lev = 1 - levenshtein(ca, cb) / Math.max(ca.length, cb.length);
  return Math.max(jac, lev);
}

export function verdictOf(score) {
  if (score >= THRESHOLDS.high) return 'HIGH';
  if (score >= THRESHOLDS.review) return 'REVIEW';
  return 'LOW';
}

const fmtEm = (v) => (v == null ? '—' : v.toFixed(3));

/**
 * @param {{fp, family, category}} subject  hasil fingerprint file eksternal
 * @param {object} entry  entri indeks katalog
 */
export function compareFontToEntry(subject, entry) {
  const A = subject.fp, B = entry.fp;
  const reasons = [];

  // Visual / struktural
  const common = Object.keys(A.chars).filter((c) => B.chars[c]);
  let visual = null, keyLetters = null;
  if (common.length >= 10) {
    const sims = common.map((c) => [c, glyphSim(A.chars[c], B.chars[c])]);
    visual = calibrate(mean(sims.map((s) => s[1])), 0.53, 0.97);
    const keys = sims.filter(([c]) => KEY_LETTERS.includes(c));
    if (keys.length >= 3) keyLetters = calibrate(mean(keys.map((s) => s[1])), 0.5, 0.97);
  }

  // Metrik (dalam em, hasil render)
  const ma = A.metrics, mb = B.metrics;
  const mParts = [
    ma.xh_cap != null && mb.xh_cap != null ? expSim(ma.xh_cap - mb.xh_cap, 0.035) : null,
    ma.x_height != null && mb.x_height != null ? expSim(ma.x_height - mb.x_height, 0.03) : null,
    ma.cap_height != null && mb.cap_height != null ? expSim(ma.cap_height - mb.cap_height, 0.03) : null,
    ma.ascender != null && mb.ascender != null ? expSim(ma.ascender - mb.ascender, 0.04) : null,
    ma.descender != null && mb.descender != null ? expSim(ma.descender - mb.descender, 0.04) : null,
  ].filter((v) => v != null);
  const metric = mParts.length ? mean(mParts) : null;

  const wParts = [ratioSim(ma.width_lower, mb.width_lower, 0.08), ratioSim(ma.width_upper, mb.width_upper, 0.08), ratioSim(ma.density, mb.density, 0.25)].filter((v) => v != null);
  const width = wParts.length ? mean(wParts) : null;

  const name = Math.max(nameSimilarity(subject.family, entry.family_name ?? ''), nameSimilarity(subject.family, entry.name));
  const sameCategory = subject.category && presetCategory(subject.category) && presetCategory(subject.category) === presetCategory(entry.category);
  const category = sameCategory ? 1 : 0;

  const parts = [
    [visual, 0.65],
    [metric, 0.22],
    [width, 0.13],
  ].filter(([v]) => v != null);
  const wsum = parts.reduce((a, [, w]) => a + w, 0);
  let score = wsum ? parts.reduce((a, [v, w]) => a + v * w, 0) / wsum : 0;
  // Nama & kategori hanya menambah (tidak mengurangi): font kloning yang diganti nama tetap terdeteksi.
  score += (1 - score) * 0.2 * (0.6 * name + 0.4 * category);
  // Nama identik menaikkan perhatian walau bentuk berbeda.
  if (name >= 0.92) score = Math.max(score, 0.5);
  const isFile = entry.source === 'FILE';
  const confidence = isFile ? 'HIGH' : 'LOW';
  // Render pengganti (font sistem) tidak mewakili bentuk asli: andalkan nama & kategori,
  // bentuk hanya sebagai petunjuk kecil, dan batasi skor ≤ 60%.
  if (!isFile) score = 0.6 * (0.5 * name + 0.3 * category + 0.2 * (visual ?? 0));
  const pct = Math.round(score * 100);

  if (isFile && visual != null && visual >= 0.6) reasons.push({ code: 'visual', params: { pct: Math.round(visual * 100), n: common.length } });
  if (isFile && keyLetters != null && keyLetters >= 0.6) reasons.push({ code: 'key_letters', params: { pct: Math.round(keyLetters * 100), letters: KEY_LETTERS.split('').filter((c) => common.includes(c)).join(' ') } });
  if (isFile && ma.xh_cap != null && mb.xh_cap != null && Math.abs(ma.xh_cap - mb.xh_cap) <= 0.03) reasons.push({ code: 'xheight', params: { a: fmtEm(ma.xh_cap), b: fmtEm(mb.xh_cap) } });
  if (isFile && ma.width_lower && mb.width_lower && Math.abs(Math.log(ma.width_lower / mb.width_lower)) <= 0.05) reasons.push({ code: 'width', params: { a: fmtEm(ma.width_lower), b: fmtEm(mb.width_lower) } });
  if (name >= 0.6) reasons.push({ code: 'name', params: { name: entry.family_name || entry.name, pct: Math.round(name * 100) } });
  if (sameCategory) reasons.push({ code: 'category', params: { category: entry.category } });
  if (entry.source !== 'FILE') reasons.push({ code: 'proxy', params: {} });

  return {
    entry,
    score: pct,
    verdict: verdictOf(pct),
    confidence,
    breakdown: { visual, key_letters: keyLetters, metric, width, name, category },
    common: common.length,
    reasons,
  };
}

let extSeq = 0;
/** Daftarkan file font eksternal sebagai FontFace sementara (tidak masuk katalog). */
export async function registerExternalFace(buffer) {
  if (typeof FontFace === 'undefined') return null;
  extSeq += 1;
  const family = `inv-watchdog-ext-${Date.now().toString(36)}-${extSeq}`;
  try {
    const face = new FontFace(family, buffer.slice(0));
    await face.load();
    document.fonts.add(face);
    return { family, face, cssFont: quoteFamily(family) };
  } catch {
    return null;
  }
}
export function releaseExternalFace(handle) {
  if (handle?.face) {
    try {
      document.fonts.delete(handle.face);
    } catch {
      /* abaikan */
    }
  }
}

/**
 * Analisis lengkap Mode A: fingerprint subjek lalu bandingkan ke seluruh indeks.
 * @param {{summary, glyphs}} report  hasil xrayBuffer
 * @param {{cssFont}} face  hasil registerExternalFace
 */
export async function analyzeFontAgainstCatalog(report, face) {
  const entries = await ensureCatalogIndex();
  const available = new Set((report.glyphs ?? []).map((g) => g.char).filter(Boolean));
  const fp = await fingerprintFont(face.cssFont, available.size ? available : null);
  const md = report.summary.metadata;
  const subject = {
    fp,
    family: md.family ?? md.full_name ?? report.summary.file?.name ?? '',
    category: guessCategoryFromName(`${md.family ?? ''} ${md.subfamily ?? ''} ${md.description ?? ''}`),
  };
  const matches = entries.map((e) => compareFontToEntry(subject, e)).sort((a, b) => b.score - a.score);
  return { subject, matches };
}

// ---------------------------------------------------------------------------
// 5. Mode B — profil visual area teks dari gambar
// ---------------------------------------------------------------------------
const PROFILE_H = 48;
const HBINS = 96;
const VBINS = 24;

/** Ambang Otsu dari histogram luminans 0..255. */
export function otsuThreshold(hist, total) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      thr = t;
    }
  }
  return thr;
}

/**
 * Binerisasi ImageData area crop.
 * @param {ImageData} img
 * @param {{threshold: number|null, polarity: 'auto'|'dark'|'light'}} opts
 *   polarity 'dark' = teks gelap di latar terang; 'light' = teks terang di latar gelap.
 */
export function binarize(img, { threshold = null, polarity = 'auto' } = {}) {
  const { data, width: w, height: h } = img;
  const lum = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    const a = data[p + 3] / 255;
    // Piksel transparan dianggap latar putih.
    const l = Math.round((0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) * a + 255 * (1 - a));
    lum[i] = l;
    hist[l]++;
  }
  const auto = otsuThreshold(hist, lum.length);
  const thr = threshold ?? auto;
  let resolved = polarity;
  if (polarity === 'auto') {
    let above = 0;
    for (let i = thr + 1; i < 256; i++) above += hist[i];
    // Kelas mayoritas = latar.
    resolved = above >= lum.length / 2 ? 'dark' : 'light';
  }
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < lum.length; i++) mask[i] = resolved === 'dark' ? (lum[i] <= thr ? 1 : 0) : lum[i] > thr ? 1 : 0;
  return { mask, w, h, threshold: thr, autoThreshold: auto, polarity: resolved };
}

function resample(arr, bins) {
  const out = new Float32Array(bins);
  const n = arr.length;
  for (let b = 0; b < bins; b++) {
    const s = Math.floor((b * n) / bins), e = Math.max(s + 1, Math.floor(((b + 1) * n) / bins));
    let sum = 0;
    for (let i = s; i < e; i++) sum += arr[i];
    out[b] = sum / (e - s);
  }
  return out;
}

/** Profil visual dari mask biner (1 = tinta). */
export function profileFromMask(mask, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, total = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        total++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0 || total < 12) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  if (bh < 4) return null;
  // Normalisasi tinggi → PROFILE_H (rata-rata area).
  const H = PROFILE_H;
  const W = Math.max(4, Math.min(2400, Math.round((bw * H) / bh)));
  const cov = new Float32Array(W * H);
  for (let gy = 0; gy < H; gy++) {
    const sy0 = y0 + Math.floor((gy * bh) / H), sy1 = Math.max(sy0 + 1, y0 + Math.floor(((gy + 1) * bh) / H));
    for (let gx = 0; gx < W; gx++) {
      const sx0 = x0 + Math.floor((gx * bw) / W), sx1 = Math.max(sx0 + 1, x0 + Math.floor(((gx + 1) * bw) / W));
      let s = 0;
      for (let y = sy0; y < sy1; y++) for (let x = sx0; x < sx1; x++) s += mask[y * w + x];
      cov[gy * W + gx] = s / ((sy1 - sy0) * (sx1 - sx0));
    }
  }
  const col = new Float32Array(W), row = new Float32Array(H);
  let ink = 0, runsH = 0, runLenH = 0, runsV = 0, runLenV = 0;
  for (let y = 0; y < H; y++) {
    let inRun = false;
    for (let x = 0; x < W; x++) {
      const v = cov[y * W + x];
      col[x] += v;
      row[y] += v;
      ink += v;
      const on = v >= 0.5;
      if (on) {
        runLenH++;
        if (!inRun) runsH++;
      }
      inRun = on;
    }
  }
  for (let x = 0; x < W; x++) {
    let inRun = false;
    for (let y = 0; y < H; y++) {
      const on = cov[y * W + x] >= 0.5;
      if (on) {
        runLenV++;
        if (!inRun) runsV++;
      }
      inRun = on;
    }
  }
  const norm = (a) => {
    const m = Math.max(...a) || 1;
    return a.map((v) => v / m);
  };
  return {
    aspect: W / H,
    density: ink / (W * H),
    hproj: norm(resample(col, HBINS)),
    vproj: norm(resample(row, VBINS)),
    strokeH: runsH ? runLenH / runsH / H : 0, // tebal goresan horizontal relatif tinggi baris
    strokeV: runsV ? runLenV / runsV / H : 0,
    crossings: runsH / H / Math.max(1, W / H), // rata-rata persilangan kontur per "lebar em"
  };
}

/**
 * Pecah mask baris teks menjadi "blob" glyph lewat celah kolom kosong, lalu
 * ubah tiap blob ke grid 16×16 yang setara dengan sidik jari glyph katalog.
 * Tidak butuh teks acuan (tanpa OCR). Huruf bersambung (script) menjadi satu blob.
 */
export function segmentBlobs(mask, w, h, maxBlobs = 40) {
  const colInk = new Uint32Array(w);
  let y0 = h, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        colInk[x]++;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (y1 < 0) return [];
  const lineH = y1 - y0 + 1;
  const segs = [];
  let start = -1;
  for (let x = 0; x <= w; x++) {
    const on = x < w && colInk[x] > 0;
    if (on && start < 0) start = x;
    if (!on && start >= 0) {
      segs.push([start, x - 1]);
      start = -1;
    }
  }
  const blobs = [];
  for (const [sx, ex] of segs) {
    let by0 = h, by1 = -1;
    for (let x = sx; x <= ex; x++)
      for (let y = y0; y <= y1; y++)
        if (mask[y * w + x]) {
          if (y < by0) by0 = y;
          if (y > by1) by1 = y;
        }
    const bw = ex - sx + 1, bh = by1 - by0 + 1;
    // Abaikan tanda baca/noda kecil dan blob yang jelas berisi banyak huruf.
    if (bh < lineH * 0.3 || bw < 2 || bw > lineH * 2.2) continue;
    const grid = new Uint8Array(GRID * GRID);
    for (let gy = 0; gy < GRID; gy++) {
      const ry0 = by0 + Math.floor((gy * bh) / GRID), ry1 = Math.max(ry0 + 1, by0 + Math.floor(((gy + 1) * bh) / GRID));
      for (let gx = 0; gx < GRID; gx++) {
        const rx0 = sx + Math.floor((gx * bw) / GRID), rx1 = Math.max(rx0 + 1, sx + Math.floor(((gx + 1) * bw) / GRID));
        let sum = 0;
        for (let y = ry0; y < ry1; y++) for (let x = rx0; x < rx1; x++) sum += mask[y * w + x];
        grid[gy * GRID + gx] = Math.round((255 * sum) / ((ry1 - ry0) * (rx1 - rx0)));
      }
    }
    blobs.push({ grid, aspect: bw / bh });
    if (blobs.length >= maxBlobs) break;
  }
  return blobs;
}

/** Rata-rata kecocokan terbaik setiap blob terhadap glyph sidik jari font. */
export function matchBlobs(blobs, fp) {
  const glyphs = Object.values(fp?.chars ?? {});
  if (!blobs.length || !glyphs.length) return null;
  const best = blobs.map((b) => {
    let top = 0;
    for (const g of glyphs) {
      let mn = 0, mx = 0;
      for (let i = 0; i < b.grid.length; i++) {
        const x = b.grid[i], y = g.grid[i];
        mn += x < y ? x : y;
        mx += x > y ? x : y;
      }
      const sim = 0.8 * (mx ? mn / mx : 1) + 0.2 * (ratioSim(b.aspect, g.aspect, 0.25) ?? 0);
      if (sim > top) top = sim;
    }
    return top;
  });
  return mean(best);
}

/** Render teks dengan font tertentu → mask biner. */
export function renderTextMask(cssFont, text, px = 72) {
  const probe = getCtx();
  probe.font = `${px}px ${cssFont}`;
  const w = Math.min(4000, Math.ceil(probe.measureText(text).width + px));
  const h = Math.ceil(px * 2);
  const c = document.createElement('canvas');
  c.width = Math.max(8, w);
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.font = `${px}px ${cssFont}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#000';
  ctx.fillText(text, px / 2, Math.round(px * 1.4));
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  const mask = new Uint8Array(c.width * c.height);
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] > 127 ? 1 : 0;
  return { mask, w: c.width, h: c.height };
}

function pearson(a, b) {
  const n = Math.min(a.length, b.length);
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}
function shiftedPearson(a, b, maxShift = 4) {
  let best = -1;
  for (let s = -maxShift; s <= maxShift; s++) {
    const n = a.length - Math.abs(s);
    const sa = a.slice(Math.max(0, s), Math.max(0, s) + n);
    const sb = b.slice(Math.max(0, -s), Math.max(0, -s) + n);
    best = Math.max(best, pearson(sa, sb));
  }
  return best;
}

/** Bandingkan profil gambar dengan profil render kandidat (+ kecocokan blob glyph). */
export function compareProfiles(img, cand, hasText, glyphMatch = null) {
  const vproj = clamp01(pearson(img.vproj, cand.vproj));
  const density = expSim(img.density - cand.density, 0.06);
  const stroke = mean([ratioSim(img.strokeH, cand.strokeH, 0.3), ratioSim(img.strokeV, cand.strokeV, 0.3)].filter((v) => v != null)) ?? 0;
  const crossings = ratioSim(img.crossings, cand.crossings, 0.3) ?? 0;
  const glyphs = glyphMatch == null ? null : calibrate(glyphMatch, 0.6, 0.88);
  let hproj = null, aspect = null, parts;
  if (hasText) {
    hproj = clamp01(shiftedPearson(img.hproj, cand.hproj));
    aspect = ratioSim(img.aspect, cand.aspect, 0.12) ?? 0;
    parts = [[glyphs, 0.3], [hproj, 0.25], [aspect, 0.15], [vproj, 0.1], [stroke, 0.1], [density, 0.05], [crossings, 0.05]];
  } else {
    parts = [[glyphs, 0.65], [stroke, 0.25], [crossings, 0.1]];
  }
  parts = parts.filter(([v]) => v != null);
  const wsum = parts.reduce((a, [, w]) => a + w, 0);
  const raw = wsum ? parts.reduce((a, [v, w]) => a + v * w, 0) / wsum : 0;
  // Tanpa teks acuan, proyeksi & kepadatan bergantung isi teks → tidak dilaporkan.
  return { raw, breakdown: { glyphs, hproj, aspect, vproj: hasText ? vproj : null, density: hasText ? density : null, stroke, crossings } };
}

export const DEFAULT_IMAGE_SAMPLE = 'Hamburgefonstiv';

/**
 * Bandingkan profil area teks gambar ke seluruh katalog.
 * @param {object} imgProfile  profileFromMask
 * @param {string} text  teks yang terlihat di gambar ('' = tidak diketahui)
 */
export async function analyzeImageAgainstCatalog(imgProfile, text, blobs = []) {
  const entries = await ensureCatalogIndex();
  const hasText = Boolean(text && text.trim());
  const sample = hasText ? text.trim() : DEFAULT_IMAGE_SAMPLE;
  const out = [];
  for (const e of entries) {
    await ensureFontLoaded(e.cssFont);
    const m = renderTextMask(e.cssFont, sample);
    const prof = profileFromMask(m.mask, m.w, m.h);
    if (!prof) continue;
    const { raw, breakdown } = compareProfiles(imgProfile, prof, hasText, matchBlobs(blobs, e.fp));
    let score = hasText ? calibrate(raw, 0.45, 0.85) : calibrate(raw, 0.25, 0.78) * 0.9; // tanpa teks acuan → estimasi lebih kasar
    const isFile = e.source === 'FILE';
    if (!isFile) score *= 0.4; // render pengganti: hanya petunjuk kategori, selalu < 45%
    const pct = Math.round(score * 100);
    const reasons = [];
    if (isFile && breakdown.glyphs != null && breakdown.glyphs >= 0.6) reasons.push({ code: 'img_glyphs', params: { pct: Math.round(breakdown.glyphs * 100), n: blobs.length } });
    if (isFile && breakdown.hproj != null && breakdown.hproj >= 0.75) reasons.push({ code: 'img_hproj', params: { pct: Math.round(breakdown.hproj * 100) } });
    if (isFile && breakdown.aspect != null && breakdown.aspect >= 0.75) reasons.push({ code: 'img_aspect', params: { a: imgProfile.aspect.toFixed(2), b: prof.aspect.toFixed(2) } });
    if (isFile && breakdown.vproj != null && breakdown.vproj >= 0.8) reasons.push({ code: 'img_vproj', params: { pct: Math.round(breakdown.vproj * 100) } });
    if (isFile && breakdown.stroke >= 0.75) reasons.push({ code: 'img_stroke', params: { pct: Math.round(breakdown.stroke * 100) } });
    if (isFile && breakdown.density != null && breakdown.density >= 0.75) reasons.push({ code: 'img_density', params: { a: (imgProfile.density * 100).toFixed(0), b: (prof.density * 100).toFixed(0) } });
    if (!isFile) reasons.push({ code: 'proxy', params: {} });
    out.push({ entry: e, score: pct, verdict: verdictOf(pct), confidence: isFile && hasText ? 'MEDIUM' : 'LOW', breakdown, reasons, sample });
    await yieldUi();
  }
  return out.sort((a, b) => b.score - a.score);
}
