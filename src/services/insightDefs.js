/**
 * Definisi murni (tanpa storage) untuk Internal Cannibalization Check (board
 * Produksi) dan Trend Radar (board Marketing & Distribusi) — dipakai
 * cannibalService, trendService, dan scripts/check-i18n.mjs.
 */

// --- Cannibalization Check ---------------------------------------------------
export const RISK_LEVELS = ['HIGH', 'MEDIUM', 'LOW'];
/** Ambang skor kemiripan (0–100). Di bawah LOW_MIN pasangan tidak ditampilkan. */
export const RISK_THRESHOLDS = { HIGH: 60, MEDIUM: 38, LOW_MIN: 18 };
/** Kode alasan pemicu kemiripan → kunci i18n `cannibal.reason_<code>`. */
export const OVERLAP_REASONS = ['same_category', 'related_category', 'shared_tags', 'shared_keywords', 'shared_style_tags', 'similar_xheight', 'similar_family', 'same_channels'];
/** Kode saran diferensiasi → `cannibal.sug_<code>`. */
export const SUGGESTIONS = ['usecase', 'keywords', 'family', 'positioning', 'schedule', 'bundle'];
/** Posisi siklus hidup pasangan → `cannibal.life_<code>`. */
export const LIFECYCLES = ['LIVE_LIVE', 'PIPELINE_LIVE', 'PIPELINE_PIPELINE'];
/** Status tinjauan tim per pasangan → `cannibal.review_<code>`. */
export const REVIEW_STATUS = ['OPEN', 'WATCH', 'INTENTIONAL', 'RESOLVED'];

/** Kelompok kategori yang berdekatan secara pasar (pembeli sering membandingkan). */
export const CATEGORY_GROUPS = [
  ['Script', 'Brush', 'Handwritten'],
  ['Serif', 'Slab Serif'],
  ['Display', 'Decorative', 'Grunge', 'Blackletter'],
  ['Sans', 'Monospace'],
];

// --- Trend Radar --------------------------------------------------------------
export const TREND_KINDS = ['STYLE', 'USECASE', 'SEASONAL', 'COMMERCIAL'];
export const MOMENTUM = ['RISING', 'STEADY', 'COOLING'];
export const TREND_PRIORITY = ['HIGH', 'MEDIUM', 'LOW'];
/** Kecocokan katalog: sudah terwakili (rilis/siap), baru di pipeline, atau belum ada. */
export const TREND_COVERAGE = ['COVERED', 'PIPELINE', 'GAP'];
export const TREND_ERRORS = ['TREND_INVALID', 'IMPORT_JSON', 'IMPORT_KIND', 'IMPORT_VERSION', 'IMPORT_SIZE', 'IMPORT_EMPTY'];
/** Contoh tren (nama & catatan diambil dari kamus `trends.sample_<id>_*`). */
export const SAMPLE_TRENDS = [
  { id: 'y2k', kind: 'STYLE', momentum: 'RISING', priority: 'HIGH', keywords: ['retro', 'y2k', 'chrome', 'bold', 'poster'], categories: ['Display'] },
  { id: 'ramadan', kind: 'SEASONAL', momentum: 'RISING', priority: 'HIGH', keywords: ['ramadan', 'eid', 'islamic', 'arabic', 'greeting'], categories: ['Script', 'Decorative'] },
  { id: 'wedding', kind: 'USECASE', momentum: 'STEADY', priority: 'MEDIUM', keywords: ['wedding', 'elegant', 'invitation', 'romantic', 'signature'], categories: ['Script'] },
  { id: 'gaming', kind: 'COMMERCIAL', momentum: 'RISING', priority: 'MEDIUM', keywords: ['gaming', 'esports', 'glitch', 'thumbnail', 'futuristic'], categories: ['Display'] },
  { id: 'grunge', kind: 'STYLE', momentum: 'COOLING', priority: 'LOW', keywords: ['distressed', 'grunge', 'texture', 'raw'], categories: ['Grunge'] },
  { id: 'ui_mono', kind: 'COMMERCIAL', momentum: 'STEADY', priority: 'MEDIUM', keywords: ['ui', 'code', 'developer', 'dashboard', 'tech'], categories: ['Monospace', 'Sans'] },
];
