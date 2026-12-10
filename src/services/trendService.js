/**
 * trendService — Trend Radar (board Marketing & Distribusi).
 *
 * Tidak menambah entitas: daftar tren disimpan di preferensi storage
 * (`trend_radar`, lewat API publik getPref/setPref sehingga ikut Export/Import
 * backup JSON). Ekspor/impor tren sendiri memakai berkas JSON terpisah
 * (`kind: 'trend-radar'`) yang divalidasi & disaring ketat lalu digabung per id.
 *
 *   Trend = { id, name, kind, momentum, priority, keywords[], categories[],
 *             peak_month 'YYYY-MM'|null, note, refs[], created_at, updated_at }
 *
 * Kecocokan katalog dihitung saat render dari record `fonts` (+ tag listing
 * `marketing_kits`) — hanya dibaca.
 */
import storage from './storageService.js';
import { TREND_KINDS, MOMENTUM, TREND_PRIORITY } from './insightDefs.js';
import { cleanTags, tokenize, normalizeToken, categoryRelation, isLiveStage } from './cannibalService.js';

export * from './insightDefs.js';
export const TREND_KIND = 'trend-radar';
export const TREND_FILE_LIMIT = 2 * 1024 * 1024;
const PREF = 'trend_radar';
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const str = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
const newId = () => `trd_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const safeId = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{3,64}$/.test(v) ? v : newId());

/** Hanya tautan http(s) yang disimpan sebagai referensi; teks lain tetap boleh di catatan. */
export function cleanRefs(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const s = str(raw, 300);
    if (!s) continue;
    try {
      const u = new URL(s);
      if (u.protocol === 'http:' || u.protocol === 'https:') out.push(u.href);
    } catch {
      /* abaikan */
    }
  }
  return [...new Set(out)].slice(0, 8);
}

export function sanitizeTrend(t) {
  if (!t || typeof t !== 'object') return null;
  const name = str(t.name, 80);
  if (!name) return null;
  return {
    id: safeId(t.id),
    name,
    kind: oneOf(t.kind, TREND_KINDS, 'STYLE'),
    momentum: oneOf(t.momentum, MOMENTUM, 'STEADY'),
    priority: oneOf(t.priority, TREND_PRIORITY, 'MEDIUM'),
    keywords: cleanTags(t.keywords).slice(0, 20),
    categories: [...new Set((Array.isArray(t.categories) ? t.categories : []).map((c) => str(c, 40)).filter(Boolean))].slice(0, 6),
    peak_month: typeof t.peak_month === 'string' && PERIOD_RE.test(t.peak_month) ? t.peak_month : null,
    note: str(t.note, 1000),
    refs: cleanRefs(t.refs),
    created_at: typeof t.created_at === 'string' ? t.created_at : new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

export function readTrends() {
  const raw = storage.getPref(PREF, []);
  return Array.isArray(raw) ? raw.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string') : [];
}

function writeTrends(list) {
  storage.setPref(PREF, list);
}

function upsert(list, entry) {
  const i = list.findIndex((x) => x.id === entry.id);
  if (i < 0) return [...list, entry];
  const next = list.slice();
  next[i] = { ...entry, created_at: list[i].created_at ?? entry.created_at };
  return next;
}

export function saveTrend(input) {
  const entry = sanitizeTrend(input);
  if (!entry) throw Object.assign(new Error('Trend invalid'), { code: 'TREND_INVALID' });
  writeTrends(upsert(readTrends(), entry));
  return entry;
}

export function removeTrend(id) {
  writeTrends(readTrends().filter((x) => x.id !== id));
}

export function patchTrend(id, patch) {
  const cur = readTrends().find((x) => x.id === id);
  if (!cur) return null;
  return saveTrend({ ...cur, ...patch });
}

// ---------------------------------------------------------------------------
// Kecocokan dengan katalog & pipeline
// ---------------------------------------------------------------------------
function fontTerms(font, kits) {
  const kit = kits.find((k) => k.font_id === font.id);
  const tags = cleanTags([...(font.mood_tags ?? []), ...(Array.isArray(kit?.listing?.tags) ? kit.listing.tags : []), ...(font.styles ?? []).flatMap((s) => s.tags ?? [])]);
  const words = tokenize(`${font.name ?? ''} ${font.description ?? ''} ${kit?.listing?.tagline ?? ''}`, { keepCategories: true });
  return { tags: new Set(tags), words: new Set(words) };
}

/** Skor kecocokan satu font terhadap tren (0–100) + kata kunci yang cocok. */
export function matchFont(trend, font, kits = []) {
  const { tags, words } = fontTerms(font, kits);
  const hits = [];
  let score = 0;
  for (const kw of trend.keywords) {
    const k = normalizeToken(kw);
    if (!k) continue;
    // Kata kunci bertingkat ("wedding invitation") cocok bila semua katanya ada.
    const parts = k.split(' ');
    if (tags.has(k) || parts.every((p) => tags.has(p))) {
      hits.push(kw);
      score += 2;
    } else if (parts.every((p) => words.has(p))) {
      hits.push(kw);
      score += 1;
    }
  }
  let cat = null;
  for (const c of trend.categories) {
    const rel = categoryRelation(c, String(font.category ?? ''));
    if (rel === 'same') cat = 'same';
    else if (rel === 'related' && !cat) cat = 'related';
  }
  const kwMax = Math.max(1, trend.keywords.length) * 2;
  const kwPart = (score / kwMax) * 70;
  const catPart = cat === 'same' ? 30 : cat === 'related' ? 12 : 0;
  const total = Math.round(Math.min(100, kwPart + catPart + (hits.length >= 2 ? 10 : 0)));
  // Cocok bila minimal satu kata kunci kena, atau kategori sama dan tren tidak punya kata kunci.
  const matched = hits.length > 0 || (cat === 'same' && !trend.keywords.length);
  return { matched, score: matched ? total : 0, hits, category: cat };
}

const PRIORITY_W = { HIGH: 3, MEDIUM: 2, LOW: 1 };
const MOMENTUM_W = { RISING: 3, STEADY: 2, COOLING: 1 };

/**
 * Hitung kecocokan setiap tren: font katalog (rilis/siap pasar) vs pipeline
 * (draft/QC/perbaikan), status cakupan, dan skor peluang 0–100.
 */
export function analyzeTrends(trends, fonts, kits = []) {
  return trends.map((trend) => {
    const matches = fonts
      .map((f) => ({ font: f, ...matchFont(trend, f, kits) }))
      .filter((m) => m.matched)
      .sort((a, b) => b.score - a.score);
    const catalog = matches.filter((m) => isLiveStage(m.font.stage_status));
    const pipeline = matches.filter((m) => !isLiveStage(m.font.stage_status));
    const coverage = catalog.length ? 'COVERED' : pipeline.length ? 'PIPELINE' : 'GAP';
    const gapW = coverage === 'GAP' ? 1 : coverage === 'PIPELINE' ? 0.6 : 0.25;
    const opportunity = Math.round(((PRIORITY_W[trend.priority] * MOMENTUM_W[trend.momentum]) / 9) * gapW * 100);
    return { trend, matches, catalog, pipeline, coverage, opportunity };
  });
}

// ---------------------------------------------------------------------------
// Ekspor / impor JSON tren
// ---------------------------------------------------------------------------
export function exportTrends(trends = readTrends()) {
  return { app: 'inviline-foundry-os', kind: TREND_KIND, version: 1, exported_at: new Date().toISOString(), trends };
}

export function downloadTrends() {
  const data = exportTrends();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `inviline-trend-radar-${data.exported_at.slice(0, 19).replace(/[:T]/g, '-')}.json`;
  a.click();
  URL.revokeObjectURL(url);
  return data;
}

/** Validasi berkas tanpa menulis apa pun. */
export function planTrendImport(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw Object.assign(new Error('JSON invalid'), { code: 'IMPORT_JSON' });
  }
  if (!parsed || parsed.app !== 'inviline-foundry-os' || parsed.kind !== TREND_KIND || !Array.isArray(parsed.trends)) {
    throw Object.assign(new Error('Not a trend file'), { code: 'IMPORT_KIND' });
  }
  if (Number(parsed.version) > 1) throw Object.assign(new Error('Newer file'), { code: 'IMPORT_VERSION' });
  const existing = new Set(readTrends().map((x) => x.id));
  const trends = [];
  let invalid = 0;
  for (const raw of parsed.trends.slice(0, 1000)) {
    const clean = sanitizeTrend(raw);
    if (clean) trends.push(clean);
    else invalid += 1;
  }
  const updated = trends.filter((x) => existing.has(x.id)).length;
  return { trends, invalid, updated, added: trends.length - updated };
}

export function applyTrendImport({ trends }) {
  writeTrends(trends.reduce(upsert, readTrends()));
}
