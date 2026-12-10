/**
 * cannibalService — Internal Cannibalization Check (board Produksi).
 *
 * Murni turunan data: profil tiap font dibangun dari record `fonts`
 * (kategori, mood_tags, deskripsi, style), tag listing di `marketing_kits`
 * dan ringkasan X-Ray terakhir di `font_releases_and_xray` — semuanya hanya
 * dibaca. Satu-satunya yang ditulis adalah status tinjauan tim per pasangan,
 * disimpan lewat preferensi storage (`cannibal_reviews`, ikut backup JSON).
 *
 * Skor kemiripan 0–100 = jumlah bobot sinyal yang tersedia, dinormalisasi
 * terhadap bobot maksimum sinyal yang bisa dibandingkan (metrik X-Ray hanya
 * dihitung bila kedua font punya data).
 */
import storage from './storageService.js';
import { PRESET_CATEGORIES } from '../data/categories.js';
import { CATEGORY_GROUPS, RISK_THRESHOLDS, REVIEW_STATUS } from './insightDefs.js';

export * from './insightDefs.js';

const LIVE_STAGES = ['PUBLISHED', 'READY_FOR_MARKETING'];
export const isLiveStage = (stage) => LIVE_STAGES.includes(stage);

const WEIGHTS = { category: 30, tags: 28, keywords: 14, style: 10, xheight: 10, family: 4, channels: 4 };
const REVIEW_PREF = 'cannibal_reviews';

// Kata umum ID/EN yang tidak membedakan positioning.
const STOPWORDS = new Set(
  (
    'dan untuk dengan yang atau dari pada di ke ini itu juga serta agar bisa akan lebih sangat ' +
    'the and for with from into this that your are was were can will more very font fonts typeface ' +
    'family style styles regular bold italic text huruf tulisan desain design'
  ).split(' '),
);
// Nama kategori sudah dinilai lewat sinyal kategori — jangan dihitung dua kali sebagai keyword.
const CATEGORY_WORDS = new Set(PRESET_CATEGORIES.flatMap((c) => c.toLowerCase().split(' ')));

const GROUP_OF = new Map(CATEGORY_GROUPS.flatMap((g, i) => g.map((c) => [c.toLowerCase(), i])));

export function normalizeToken(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Pecah teks bebas menjadi kata kunci (≥ 3 huruf, tanpa stopword; nama kategori dibuang kecuali `keepCategories`). */
export function tokenize(text, { keepCategories = false } = {}) {
  return normalizeToken(text)
    .split(' ')
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w) && (keepCategories || !CATEGORY_WORDS.has(w)));
}

/** Rapikan daftar tag: huruf kecil, unik, tanpa kosong. */
export function cleanTags(list) {
  return [...new Set((Array.isArray(list) ? list : []).map((x) => normalizeToken(x)).filter(Boolean))];
}

function jaccard(a, b) {
  if (!a.size || !b.size) return { score: 0, shared: [] };
  const shared = [...a].filter((x) => b.has(x));
  return { score: shared.length / (a.size + b.size - shared.length), shared };
}

function latestReport(fontId, releases) {
  return (
    releases
      .filter((r) => r.font_id === fontId && r.xray_report?.metrics)
      .sort((a, b) => String(b.released_at ?? b.created_at ?? '').localeCompare(String(a.released_at ?? a.created_at ?? '')))[0]?.xray_report ?? null
  );
}

/**
 * Profil pembanding satu font. `kits` opsional (tag listing ikut dihitung).
 */
export function buildProfile(font, { releases = [], kits = [] } = {}) {
  const kit = kits.find((k) => k.font_id === font.id);
  const listingTags = Array.isArray(kit?.listing?.tags) ? kit.listing.tags : [];
  const tags = new Set(cleanTags([...(font.mood_tags ?? []), ...listingTags]));
  const keywords = new Set(tokenize(`${font.description ?? ''} ${kit?.listing?.tagline ?? ''} ${kit?.listing?.short_desc ?? ''}`).filter((w) => !tags.has(w)));
  const styles = Array.isArray(font.styles) ? font.styles : [];
  const styleTags = new Set(cleanTags(styles.flatMap((s) => [...(s.tags ?? []), s.width && s.width !== 'Normal' ? s.width : null].filter(Boolean))));
  const report = latestReport(font.id, releases);
  const m = report?.metrics;
  const xRatio = m?.x_height && m?.cap_height ? m.x_height / m.cap_height : null;
  const channels = new Set((font.channels ?? []).filter((c) => ['LIVE', 'SCHEDULED'].includes(c.status)).map((c) => c.preset_key ?? normalizeToken(c.name)));
  return {
    font,
    id: font.id,
    category: String(font.category ?? ''),
    tags,
    keywords,
    styleTags,
    styleCount: styles.length,
    hasItalic: styles.some((s) => s.italic),
    xRatio,
    channels,
    live: isLiveStage(font.stage_status),
  };
}

export function categoryRelation(a, b) {
  const ka = a.toLowerCase();
  const kb = b.toLowerCase();
  if (!ka || !kb) return null;
  if (ka === kb) return 'same';
  const ga = GROUP_OF.get(ka);
  return ga != null && ga === GROUP_OF.get(kb) ? 'related' : null;
}

export function riskOf(score) {
  if (score >= RISK_THRESHOLDS.HIGH) return 'HIGH';
  if (score >= RISK_THRESHOLDS.MEDIUM) return 'MEDIUM';
  return 'LOW';
}

/**
 * Bandingkan dua profil. Mengembalikan skor, alasan ({ code, params }) dan
 * saran diferensiasi (kode). `b` boleh berupa profil konsep (tanpa font).
 */
export function compareProfiles(a, b) {
  const reasons = [];
  let got = 0;
  let max = WEIGHTS.category + WEIGHTS.tags + WEIGHTS.keywords + WEIGHTS.style + WEIGHTS.family;

  const rel = categoryRelation(a.category, b.category);
  if (rel === 'same') {
    got += WEIGHTS.category;
    reasons.push({ code: 'same_category', params: { category: a.category } });
  } else if (rel === 'related') {
    got += WEIGHTS.category * 0.5;
    reasons.push({ code: 'related_category', params: { a: a.category, b: b.category } });
  }

  const tagSim = jaccard(a.tags, b.tags);
  if (tagSim.shared.length) {
    // Satu tag sama sudah sinyal; makin banyak makin kuat (Jaccard + bonus jumlah).
    got += WEIGHTS.tags * Math.min(1, tagSim.score + tagSim.shared.length * 0.12);
    reasons.push({ code: 'shared_tags', params: { list: tagSim.shared.slice(0, 6).join(', '), n: tagSim.shared.length } });
  }

  const kwSim = jaccard(a.keywords, b.keywords);
  if (kwSim.shared.length) {
    got += WEIGHTS.keywords * Math.min(1, kwSim.score * 2 + kwSim.shared.length * 0.08);
    reasons.push({ code: 'shared_keywords', params: { list: kwSim.shared.slice(0, 6).join(', '), n: kwSim.shared.length } });
  }

  const stSim = jaccard(a.styleTags, b.styleTags);
  if (stSim.shared.length) {
    got += WEIGHTS.style * Math.min(1, stSim.score + 0.3);
    reasons.push({ code: 'shared_style_tags', params: { list: stSim.shared.join(', ') } });
  }

  if (a.styleCount && b.styleCount && Math.abs(a.styleCount - b.styleCount) <= 1 && a.hasItalic === b.hasItalic) {
    got += WEIGHTS.family;
    reasons.push({ code: 'similar_family', params: { a: a.styleCount, b: b.styleCount } });
  }

  if (a.xRatio != null && b.xRatio != null) {
    max += WEIGHTS.xheight;
    const diff = Math.abs(a.xRatio - b.xRatio);
    if (diff <= 0.06) {
      got += WEIGHTS.xheight * (1 - diff / 0.06);
      reasons.push({ code: 'similar_xheight', params: { a: Math.round(a.xRatio * 100), b: Math.round(b.xRatio * 100) } });
    }
  }

  if (a.channels?.size && b.channels?.size) {
    max += WEIGHTS.channels;
    const ch = jaccard(a.channels, b.channels);
    if (ch.shared.length) {
      got += WEIGHTS.channels * ch.score;
      reasons.push({ code: 'same_channels', params: { n: ch.shared.length } });
    }
  }

  // Tanpa kesamaan kategori maupun tag, kemiripan teks saja tidak cukup kuat.
  const anchored = rel || tagSim.shared.length;
  const score = Math.round((got / max) * 100 * (anchored ? 1 : 0.6));
  const lifecycle = a.live && b.live ? 'LIVE_LIVE' : a.live || b.live ? 'PIPELINE_LIVE' : 'PIPELINE_PIPELINE';
  return { score, risk: riskOf(score), reasons, lifecycle, suggestions: suggestFor(reasons, lifecycle, score), uniqueA: [...a.tags].filter((x) => !b.tags.has(x)), uniqueB: [...b.tags].filter((x) => !a.tags.has(x)) };
}

function suggestFor(reasons, lifecycle, score) {
  const codes = new Set(reasons.map((r) => r.code));
  const out = [];
  if (codes.has('same_category') || codes.has('related_category')) out.push('usecase');
  if (codes.has('shared_tags') || codes.has('shared_keywords')) out.push('keywords');
  if (codes.has('shared_style_tags') || codes.has('similar_xheight') || codes.has('similar_family')) out.push('family');
  if (score >= RISK_THRESHOLDS.HIGH) out.push('positioning');
  if (lifecycle === 'PIPELINE_LIVE' || lifecycle === 'PIPELINE_PIPELINE') out.push('schedule');
  if (lifecycle === 'LIVE_LIVE' && score >= RISK_THRESHOLDS.MEDIUM) out.push('bundle');
  return out.length ? out : ['keywords'];
}

export const pairKey = (a, b) => (a < b ? `${a}__${b}` : `${b}__${a}`);

/** Semua pasangan font dengan skor ≥ LOW_MIN, terurut dari skor tertinggi. */
export function findOverlaps(fonts, { releases = [], kits = [] } = {}) {
  const profiles = fonts.map((f) => buildProfile(f, { releases, kits }));
  const pairs = [];
  for (let i = 0; i < profiles.length; i += 1) {
    for (let j = i + 1; j < profiles.length; j += 1) {
      const res = compareProfiles(profiles[i], profiles[j]);
      if (res.score < RISK_THRESHOLDS.LOW_MIN) continue;
      pairs.push({ key: pairKey(profiles[i].id, profiles[j].id), a: profiles[i].font, b: profiles[j].font, ...res });
    }
  }
  return pairs.sort((x, y) => y.score - x.score);
}

/** Uji konsep rilis baru (kategori + tag + deskripsi) terhadap katalog. */
export function checkConcept({ category, tags, description }, fonts, { releases = [], kits = [] } = {}) {
  const concept = {
    id: '__concept__',
    category: String(category ?? ''),
    tags: new Set(cleanTags(tags)),
    keywords: new Set(tokenize(description)),
    styleTags: new Set(),
    styleCount: 0,
    hasItalic: false,
    xRatio: null,
    channels: new Set(),
    live: false,
  };
  concept.keywords = new Set([...concept.keywords].filter((w) => !concept.tags.has(w)));
  return fonts
    .map((f) => ({ font: f, ...compareProfiles(concept, buildProfile(f, { releases, kits })) }))
    .filter((r) => r.score >= RISK_THRESHOLDS.LOW_MIN)
    .sort((x, y) => y.score - x.score);
}

// ---------------------------------------------------------------------------
// Status tinjauan per pasangan (preferensi storage, ikut backup JSON)
// ---------------------------------------------------------------------------
export function readReviews() {
  const r = storage.getPref(REVIEW_PREF, {});
  return r && typeof r === 'object' && !Array.isArray(r) ? r : {};
}

export function setReview(key, status, note) {
  if (!REVIEW_STATUS.includes(status) || typeof key !== 'string') return;
  const all = { ...readReviews() };
  const prev = all[key] ?? {};
  if (status === 'OPEN' && !(note ?? prev.note)) delete all[key];
  else all[key] = { status, note: String(note ?? prev.note ?? '').slice(0, 500), updated_at: new Date().toISOString() };
  storage.setPref(REVIEW_PREF, all);
}

export function reviewOf(reviews, key) {
  const r = reviews[key];
  return { status: REVIEW_STATUS.includes(r?.status) ? r.status : 'OPEN', note: typeof r?.note === 'string' ? r.note : '' };
}
