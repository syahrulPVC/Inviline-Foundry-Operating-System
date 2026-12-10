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
    hasFontFile: source === 'FILE', // false = dibandingkan dengan render fallback kategori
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
// 5. Mode B — praproses gambar → profil baris + blob glyph → multi-sinyal
// ---------------------------------------------------------------------------
const PROFILE_H = 48; // tinggi baris ternormalisasi (px) untuk fitur proyeksi/goresan
const HBINS = 96;
const VBINS = 24;

export const DEFAULT_IMAGE_SAMPLE = 'Hamburgefonstiv';
export const PREPROCESS_DEFAULTS = Object.freeze({
  polarity: 'auto', // 'auto' | 'dark' (teks gelap di latar terang) | 'light' (teks terang di latar gelap)
  invert: false,
  autoThreshold: true,
  threshold: 128,
  contrast: 1,
  brightness: 0,
  despeckle: 6, // komponen tinta < N px dibuang
});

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

/** Label komponen terhubung (4-tetangga); buang yang lebih kecil dari minArea. */
function despeckle(mask, w, h, minArea) {
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let comps = 0, removed = 0;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start]) continue;
    comps++;
    let sp = 0, n = 0;
    stack[sp++] = start;
    label[start] = comps;
    const members = [];
    while (sp) {
      const i = stack[--sp];
      members.push(i);
      n++;
      const x = i % w;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w];
      for (const j of nb) {
        if (j >= 0 && j < mask.length && mask[j] && !label[j]) {
          label[j] = comps;
          stack[sp++] = j;
        }
      }
    }
    if (n < minArea) {
      for (const i of members) mask[i] = 0;
      removed++;
    }
  }
  return { components: comps - removed, removed };
}

/**
 * Praproses area crop: kontras/kecerahan → ambang (Otsu/manual) → polaritas →
 * invert → bersihkan bintik. Mengembalikan mask biner (1 = tinta), luminans
 * yang sudah disesuaikan (untuk live preview), dan penilaian keterbacaan.
 * @param {ImageData} img
 */
export function preprocessImage(img, opts = {}) {
  const o = { ...PREPROCESS_DEFAULTS, ...opts };
  const { data, width: w, height: h } = img;
  const lum = new Uint8ClampedArray(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    const a = data[p + 3] / 255;
    const l = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) * a + 255 * (1 - a); // transparan = putih
    const v = (l - 128) * o.contrast + 128 + o.brightness;
    lum[i] = v; // Uint8ClampedArray menjepit 0..255
    hist[lum[i]]++;
  }
  const autoThreshold = otsuThreshold(hist, lum.length);
  const thr = o.autoThreshold ? autoThreshold : o.threshold;
  let polarity = o.polarity;
  if (polarity === 'auto') {
    let above = 0;
    for (let i = thr + 1; i < 256; i++) above += hist[i];
    polarity = above >= lum.length / 2 ? 'dark' : 'light'; // kelas mayoritas = latar
  }
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < lum.length; i++) {
    const ink = polarity === 'dark' ? lum[i] <= thr : lum[i] > thr;
    mask[i] = ink !== o.invert ? 1 : 0;
  }
  const { components, removed } = despeckle(mask, w, h, o.despeckle);
  let ink = 0;
  for (let i = 0; i < mask.length; i++) ink += mask[i];
  const inkRatio = ink / mask.length;
  // Tinta menyentuh tepi crop di sebagian besar keliling → kemungkinan latar ikut terbaca sebagai tinta.
  let edgeInk = 0;
  for (let x = 0; x < w; x++) edgeInk += mask[x] + mask[(h - 1) * w + x];
  for (let y = 0; y < h; y++) edgeInk += mask[y * w] + mask[y * w + w - 1];
  const edgeRatio = edgeInk / (2 * (w + h));
  const issues = [];
  if (!ink) issues.push('EMPTY');
  else {
    if (inkRatio < 0.015) issues.push('SPARSE');
    if (inkRatio > 0.6 || edgeRatio > 0.5) issues.push('DENSE');
    if (components > 160) issues.push('NOISY');
  }
  return { mask, lum, w, h, threshold: thr, autoThreshold, polarity, invert: o.invert, stats: { inkRatio, components, removed, edgeRatio }, issues, quality: issues.length ? (issues.includes('EMPTY') ? 'BAD' : 'WARN') : 'OK' };
}

/** Kotak tinta dari mask (null bila kosong). */
export function maskInkBox(mask, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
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

/**
 * Profil baris dari mask biner. Tinggi tinta dinormalisasi ke PROFILE_H px
 * sehingga skala gambar tidak memengaruhi fitur.
 */
export function profileFromMask(mask, w, h) {
  const box = maskInkBox(mask, w, h);
  if (!box) return null;
  const { x0, y0 } = box;
  const bw = box.x1 - x0 + 1, bh = box.y1 - y0 + 1;
  if (bh < 4 || bw * bh < 12) return null;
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
  let ink = 0, runsH = 0, runLenH = 0, runsV = 0, runLenV = 0, on = 0, edge = 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? false : cov[y * W + x] >= 0.5);
  for (let y = 0; y < H; y++) {
    let inRun = false;
    for (let x = 0; x < W; x++) {
      const v = cov[y * W + x];
      col[x] += v;
      row[y] += v;
      ink += v;
      const isOn = v >= 0.5;
      if (isOn) {
        on++;
        runLenH++;
        if (!inRun) runsH++;
        if (!at(x - 1, y) || !at(x + 1, y) || !at(x, y - 1) || !at(x, y + 1)) edge++;
      }
      inRun = isOn;
    }
  }
  for (let x = 0; x < W; x++) {
    let inRun = false;
    for (let y = 0; y < H; y++) {
      const isOn = cov[y * W + x] >= 0.5;
      if (isOn) {
        runLenV++;
        if (!inRun) runsV++;
      }
      inRun = isOn;
    }
  }
  const norm = (a) => {
    const m = Math.max(...a) || 1;
    return a.map((v) => v / m);
  };
  return {
    aspect: W / H, // rasio aspek kotak teks (lebar/tinggi tinta)
    density: ink / (W * H),
    contour: on ? edge / on : 0, // kepadatan kontur: piksel tepi / piksel tinta
    hproj: norm(resample(col, HBINS)),
    vproj: norm(resample(row, VBINS)),
    strokeH: runsH ? runLenH / runsH / H : 0,
    strokeV: runsV ? runLenV / runsV / H : 0,
    crossings: runsH / H / Math.max(1, W / H),
  };
}

/**
 * Pecah mask baris menjadi blob glyph lewat celah kolom kosong. Setiap blob
 * dinormalisasi ke grid 16×16 + proporsi relatif tinggi baris (rh, ry) agar
 * skala gambar tidak berpengaruh. Blob lebar (huruf bersambung) ditandai `wide`.
 */
export function segmentBlobs(mask, w, h, maxBlobs = 60) {
  const box = maskInkBox(mask, w, h);
  if (!box) return [];
  const { y0, y1 } = box;
  const lineH = y1 - y0 + 1;
  const colInk = new Uint32Array(w);
  for (let y = y0; y <= y1; y++) for (let x = 0; x < w; x++) colInk[x] += mask[y * w + x];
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
    let by0 = h, by1 = -1, area = 0;
    for (let x = sx; x <= ex; x++)
      for (let y = y0; y <= y1; y++)
        if (mask[y * w + x]) {
          area++;
          if (y < by0) by0 = y;
          if (y > by1) by1 = y;
        }
    const bw = ex - sx + 1, bh = by1 - by0 + 1;
    if (bh < lineH * 0.3 || bw < 2) continue; // tanda baca/noda kecil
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
    blobs.push({
      grid,
      aspect: bw / bh,
      rh: bh / lineH, // tinggi relatif baris
      ry: ((by0 + by1) / 2 - y0) / lineH, // posisi tengah relatif baris
      fill: area / (bw * bh),
      wide: bw > lineH * 2.2,
      box: { x0: sx, y0: by0, x1: ex, y1: by1 },
    });
    if (blobs.length >= maxBlobs) break;
  }
  return blobs;
}

const ruzicka = (a, b) => {
  let mn = 0, mx = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    mn += x < y ? x : y;
    mx += x > y ? x : y;
  }
  return mx ? mn / mx : 1;
};

/** Kemiripan dua blob (bentuk + proporsi relatif baris). */
function blobSim(a, b) {
  return 0.65 * ruzicka(a.grid, b.grid) + 0.15 * (ratioSim(a.aspect, b.aspect, 0.25) ?? 0) + 0.1 * expSim(a.rh - b.rh, 0.12) + 0.1 * expSim(a.ry - b.ry, 0.1);
}

/**
 * Penyelarasan urutan blob gambar ↔ blob render kandidat (DP, boleh melewati
 * blob yang tak berpasangan). Dipakai saat teks sampel diketahui.
 */
export function alignBlobs(A, B) {
  const n = A.length, m = B.length;
  if (!n || !m) return { pairs: [], meanSim: null, coverage: 0 };
  const sim = Array.from({ length: n }, (_, i) => B.map((b) => blobSim(A[i], b)));
  const dp = Array.from({ length: n + 1 }, () => new Float32Array(m + 1));
  const bt = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const match = dp[i - 1][j - 1] + (sim[i - 1][j - 1] - 0.45);
      let best = dp[i - 1][j], dir = 1;
      if (dp[i][j - 1] > best) (best = dp[i][j - 1]), (dir = 2);
      if (match > best) (best = match), (dir = 3);
      dp[i][j] = best;
      bt[i][j] = dir;
    }
  const pairs = [];
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const d = bt[i][j];
    if (d === 3) {
      pairs.unshift([i - 1, j - 1, sim[i - 1][j - 1]]);
      i--;
      j--;
    } else if (d === 1) i--;
    else j--;
  }
  return { pairs, meanSim: pairs.length ? mean(pairs.map((p) => p[2])) : null, coverage: pairs.length / Math.max(n, m) };
}

/** Tanpa teks: rata-rata kecocokan terbaik tiap blob terhadap glyph sidik jari font. */
export function matchBlobs(blobs, fp) {
  const glyphs = Object.values(fp?.chars ?? {});
  const usable = blobs.filter((b) => !b.wide);
  if (!usable.length || !glyphs.length) return null;
  return mean(
    usable.map((b) => {
      let top = 0;
      for (const g of glyphs) {
        const sim = 0.8 * ruzicka(b.grid, g.grid) + 0.2 * (ratioSim(b.aspect, g.aspect, 0.25) ?? 0);
        if (sim > top) top = sim;
      }
      return top;
    }),
  );
}

/**
 * Render teks dengan font tertentu → mask biner.
 * `matchInkHeight` (px): bila gambar sumber beresolusi kecil, render kandidat
 * dibuat setinggi tinta aslinya lalu diperbesar dengan cara yang sama seperti
 * crop gambar, sehingga blur/antialias kedua sisi sebanding.
 */
export function renderTextMask(cssFont, text, px = 72, { matchInkHeight = null } = {}) {
  const probe = getCtx();
  probe.font = `${px}px ${cssFont}`;
  const draw = (size) => {
    const c = document.createElement('canvas');
    c.width = Math.max(8, Math.min(4000, Math.ceil(getCtx().measureText(text).width * (size / px) + size)));
    c.height = Math.ceil(size * 2);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.font = `${size}px ${cssFont}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#000';
    ctx.fillText(text, size / 2, Math.round(size * 1.4));
    return c;
  };
  let c = draw(px);
  if (matchInkHeight && matchInkHeight < 40) {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let y0 = c.height, y1 = -1;
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++)
        if (d[(y * c.width + x) * 4 + 3] > 127) {
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
          break;
        }
    const inkH = y1 - y0 + 1;
    if (inkH > 0) {
      const small = draw(Math.max(4, (px * matchInkHeight) / inkH));
      const k = Math.min(6, px / Math.max(4, (px * matchInkHeight) / inkH));
      const big = document.createElement('canvas');
      big.width = Math.round(small.width * k);
      big.height = Math.round(small.height * k);
      const bctx = big.getContext('2d', { willReadFrequently: true });
      bctx.imageSmoothingQuality = 'high';
      bctx.drawImage(small, 0, 0, big.width, big.height);
      c = big;
    }
  }
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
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
    best = Math.max(best, pearson(a.slice(Math.max(0, s), Math.max(0, s) + n), b.slice(Math.max(0, -s), Math.max(0, -s) + n)));
  }
  return best;
}

/** Bobot sinyal Mode B. Teks sampel diisi → bentuk karakter berpasangan diberi bobot tertinggi. */
export const IMAGE_WEIGHTS = {
  withText: { known: 0.38, hproj: 0.14, aspect: 0.1, vproj: 0.08, free: 0.06, stroke: 0.08, contour: 0.07, crossings: 0.04, density: 0.05 },
  // Tanpa teks, kandidat dirender dengan string lain → goresan/kontur bergantung isi teks, bobotnya kecil.
  noText: { free: 0.8, charAspect: 0.1, stroke: 0.05, contour: 0.05 },
};

/**
 * Bandingkan profil + blob gambar dengan render kandidat. Semua sinyal 0..1.
 * @returns {{ raw, signals, groups, debug }}
 */
export const LOW_RES_INK_PX = 32; // di bawah ini goresan/kontur tak andal (blur, JPEG, ambang)

export function compareImageSignals(img, cand, { hasText, imgBlobs, candBlobs, fp, lowRes = false }) {
  const stroke = mean([ratioSim(img.strokeH, cand.strokeH, 0.3), ratioSim(img.strokeV, cand.strokeV, 0.3)].filter((v) => v != null)) ?? 0;
  const signals = {
    stroke,
    contour: ratioSim(img.contour, cand.contour, 0.2) ?? 0,
    crossings: ratioSim(img.crossings, cand.crossings, 0.3) ?? 0,
    free: (() => {
      const m = matchBlobs(imgBlobs, fp);
      return m == null ? null : lowRes ? calibrate(m, 0.55, 0.85) : calibrate(m, 0.6, 0.88);
    })(),
  };
  const debug = { imgBlobs: imgBlobs.length, candBlobs: candBlobs?.length ?? 0, paired: 0, perPair: [], lowRes };
  if (hasText) {
    signals.hproj = clamp01(shiftedPearson(img.hproj, cand.hproj));
    signals.aspect = ratioSim(img.aspect, cand.aspect, 0.12) ?? 0;
    signals.vproj = clamp01(pearson(img.vproj, cand.vproj));
    signals.density = expSim(img.density - cand.density, 0.06);
    const al = alignBlobs(imgBlobs, candBlobs ?? []);
    signals.known = al.meanSim == null ? null : calibrate(al.meanSim, lowRes ? 0.5 : 0.55, lowRes ? 0.86 : 0.92) * (0.4 + 0.6 * al.coverage);
    debug.paired = al.pairs.length;
    debug.coverage = al.coverage;
    debug.perPair = al.pairs.map(([i, j, sim]) => ({ i, j, sim }));
  } else {
    const usable = imgBlobs.filter((b) => !b.wide);
    const ga = mean(Object.values(fp?.chars ?? {}).map((g) => g.aspect));
    const ia = mean(usable.map((b) => b.aspect));
    signals.charAspect = ga && ia ? ratioSim(ia, ga, 0.25) : null;
  }
  let weights = hasText ? IMAGE_WEIGHTS.withText : IMAGE_WEIGHTS.noText;
  // Resolusi rendah: sinyal goresan/kontur/kepadatan diturunkan bobotnya (tetap ditampilkan di debug).
  if (lowRes) weights = Object.fromEntries(Object.entries(weights).map(([k, w]) => [k, ['stroke', 'contour', 'density', 'crossings'].includes(k) ? +(w * 0.3).toFixed(3) : w]));
  const parts = Object.entries(weights).filter(([k]) => signals[k] != null);
  const wsum = parts.reduce((a, [, w]) => a + w, 0);
  const raw = wsum ? parts.reduce((a, [k, w]) => a + signals[k] * w, 0) / wsum : 0;
  const avg = (keys) => {
    const v = keys.map((k) => signals[k]).filter((x) => x != null);
    return v.length ? mean(v) : null;
  };
  const groups = {
    proportion: avg(hasText ? ['aspect', 'vproj', 'hproj'] : ['charAspect']),
    shape: hasText ? signals.known ?? signals.free : signals.free,
    stroke: avg(['stroke', 'contour', 'crossings', 'density']),
  };
  return { raw, signals, weights, groups, debug };
}

/**
 * Bandingkan hasil praproses gambar ke seluruh katalog.
 * @param {{mask, w, h}} pre  hasil preprocessImage
 * @param {string} text  teks yang terlihat ('' = tidak diketahui)
 */
export async function analyzeImageAgainstCatalog(pre, text) {
  const imgProfile = profileFromMask(pre.mask, pre.w, pre.h);
  if (!imgProfile) return { matches: [], imgBlobs: [], profile: null };
  const imgBlobs = segmentBlobs(pre.mask, pre.w, pre.h);
  // Tinggi tinta baris di resolusi asli gambar (sebelum diperbesar praproses).
  const box = maskInkBox(pre.mask, pre.w, pre.h);
  const srcInkHeight = box ? (box.y1 - box.y0 + 1) / (pre.scale ?? 1) : null;
  const lowRes = srcInkHeight != null && srcInkHeight < LOW_RES_INK_PX;
  const entries = await ensureCatalogIndex();
  const sample = text && text.trim() ? text.trim().replace(/\s+/g, ' ') : '';
  const hasText = Boolean(sample);
  const renderText = hasText ? sample : DEFAULT_IMAGE_SAMPLE;
  // Label karakter untuk debug: valid bila jumlah blob render = jumlah karakter non-spasi.
  const textChars = [...renderText.replace(/\s/g, '')];
  const out = [];
  for (const e of entries) {
    await ensureFontLoaded(e.cssFont);
    const m = renderTextMask(e.cssFont, renderText, 72, { matchInkHeight: srcInkHeight });
    const prof = profileFromMask(m.mask, m.w, m.h);
    if (!prof) continue;
    const candBlobs = hasText ? segmentBlobs(m.mask, m.w, m.h) : null;
    const r = compareImageSignals(imgProfile, prof, { hasText, imgBlobs, candBlobs, fp: e.fp, lowRes });
    const labeled = candBlobs && candBlobs.length === textChars.length;
    r.debug.perPair = r.debug.perPair.map((p) => ({ ...p, ch: labeled ? textChars[p.j] : null }));
    r.debug.labeled = labeled;
    // Gerbang bentuk: proporsi & goresan mirip untuk banyak font sekeluarga gaya, jadi skor akhir
    // dibatasi oleh kecocokan bentuk karakter (sinyal paling diskriminatif).
    const shape = hasText ? r.signals.known : r.signals.free;
    const gate = shape == null ? 0.8 : calibrate(shape, 0.4, 0.95);
    let score = hasText ? Math.min(calibrate(r.raw, 0.45, 0.92), gate) : calibrate(r.raw, 0.45, 0.97) * 0.9; // tanpa teks → estimasi lebih kasar
    r.debug.gate = hasText ? gate : null;
    const hasFontFile = e.hasFontFile ?? e.source === 'FILE';
    if (!hasFontFile) score = Math.min(score * 0.4, 0.4); // fallback kategori: selalu < 45%
    const pct = Math.round(score * 100);
    const s = r.signals;
    const reasons = [];
    if (!hasFontFile) reasons.push({ code: 'proxy', params: {} });
    else {
      if (s.known != null && s.known >= 0.6) reasons.push({ code: 'img_known', params: { pct: Math.round(s.known * 100), paired: r.debug.paired, total: Math.max(r.debug.imgBlobs, r.debug.candBlobs) } });
      if (s.free != null && s.free >= 0.6) reasons.push({ code: 'img_glyphs', params: { pct: Math.round(s.free * 100), n: imgBlobs.length } });
      if (s.hproj != null && s.hproj >= 0.75) reasons.push({ code: 'img_hproj', params: { pct: Math.round(s.hproj * 100) } });
      if (s.aspect != null && s.aspect >= 0.75) reasons.push({ code: 'img_aspect', params: { a: imgProfile.aspect.toFixed(2), b: prof.aspect.toFixed(2) } });
      if (s.vproj != null && s.vproj >= 0.8) reasons.push({ code: 'img_vproj', params: { pct: Math.round(s.vproj * 100) } });
      if (s.stroke >= 0.75) reasons.push({ code: 'img_stroke', params: { pct: Math.round(s.stroke * 100) } });
      if (s.contour >= 0.8) reasons.push({ code: 'img_contour', params: { a: imgProfile.contour.toFixed(2), b: prof.contour.toFixed(2) } });
    }
    out.push({
      entry: e,
      hasFontFile,
      score: pct,
      verdict: verdictOf(pct),
      confidence: hasFontFile && hasText ? 'MEDIUM' : 'LOW',
      signals: s,
      weights: r.weights,
      groups: r.groups,
      debug: { ...r.debug, raw: r.raw },
      reasons,
      sample: renderText,
    });
    await yieldUi();
  }
  out.sort((a, b) => b.score - a.score);
  return { matches: out, imgBlobs, profile: imgProfile, srcInkHeight, lowRes };
}

/**
 * Contoh uji cepat: gambar sintetis berisi teks dengan font katalog (atau font
 * sistem bila belum ada file), lengkap dengan area crop & teks yang diketahui.
 * @param {'poster'|'paper'|'small'} variant
 */
export function makeSampleImage(variant, cssFont, text) {
  const cfg = {
    poster: { w: 960, h: 360, px: 92, y: 230, bg: ['#141a3a', '#3a1430'], fg: '#f1f1e6', noise: 0, blur: 0 },
    paper: { w: 900, h: 300, px: 70, y: 185, bg: ['#efe6d2', '#e2d6bd'], fg: '#2a2622', noise: 28, blur: 0.7 },
    small: { w: 420, h: 120, px: 26, y: 72, bg: ['#ffffff', '#f2f2f2'], fg: '#111111', noise: 10, blur: 0.4 },
  }[variant];
  const c = document.createElement('canvas');
  c.width = cfg.w;
  c.height = cfg.h;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, cfg.w, cfg.h);
  g.addColorStop(0, cfg.bg[0]);
  g.addColorStop(1, cfg.bg[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, cfg.w, cfg.h);
  // Teks pengganggu kecil di atas (harus dikeluarkan lewat crop).
  ctx.fillStyle = cfg.fg;
  ctx.globalAlpha = 0.55;
  ctx.font = `${Math.round(cfg.px * 0.28)}px ui-monospace, monospace`;
  ctx.fillText('INVILINE · SAMPLE', Math.round(cfg.px * 0.4), Math.round(cfg.px * 0.5));
  ctx.globalAlpha = 1;
  if (cfg.blur) ctx.filter = `blur(${cfg.blur}px)`;
  ctx.font = `${cfg.px}px ${cssFont}`;
  const x = Math.round(cfg.px * 0.4);
  ctx.fillText(text, x, cfg.y);
  ctx.filter = 'none';
  const tw = ctx.measureText(text).width;
  if (cfg.noise) {
    const img = ctx.getImageData(0, 0, cfg.w, cfg.h);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
    for (let i = 0; i < img.data.length; i += 4) {
      const n = rnd() * cfg.noise;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
  }
  const pad = Math.round(cfg.px * 0.25);
  const crop = { x: Math.max(0, x - pad), y: Math.max(0, cfg.y - cfg.px - pad), w: Math.min(cfg.w, tw + 2 * pad), h: Math.min(cfg.h, Math.round(cfg.px * 1.35) + 2 * pad) };
  crop.w = Math.min(crop.w, cfg.w - crop.x);
  crop.h = Math.min(crop.h, cfg.h - crop.y);
  return { dataUrl: c.toDataURL('image/png'), crop, w: cfg.w, h: cfg.h };
}
