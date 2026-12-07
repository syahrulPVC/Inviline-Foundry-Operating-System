/**
 * Kategori gaya font. Nilai yang disimpan di `fonts.category` selalu nama
 * kanonik berbahasa Inggris (mis. "Slab Serif") agar backup JSON stabil lintas
 * bahasa; label tampilan diambil dari kamus `category.<key>`.
 * Kategori kustom disimpan apa adanya (dirapikan) dan ditampilkan tanpa terjemahan.
 */
export const PRESET_CATEGORIES = [
  'Display',
  'Script',
  'Grunge',
  'Sans',
  'Serif',
  'Slab Serif',
  'Brush',
  'Handwritten',
  'Blackletter',
  'Monospace',
  'Decorative',
];

export const DEFAULT_CATEGORY = 'Sans';
export const CATEGORY_MAX_LENGTH = 40;

/** "Slab Serif" → "slab_serif" (kunci kamus `category.slab_serif`). */
export function categoryKey(c) {
  return String(c ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

const PRESET_BY_KEY = new Map(PRESET_CATEGORIES.map((c) => [categoryKey(c), c]));

export function presetCategory(c) {
  return PRESET_BY_KEY.get(categoryKey(c)) ?? null;
}

export function isPresetCategory(c) {
  return presetCategory(c) === c;
}

/**
 * Rapikan input kategori: trim, spasi tunggal, maks 40 karakter; cocokkan ke
 * preset tanpa peduli huruf/pemisah ("slab-serif" → "Slab Serif").
 * Kosong → null.
 */
export function normalizeCategory(value) {
  const v = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CATEGORY_MAX_LENGTH)
    .trim();
  if (!v) return null;
  return presetCategory(v) ?? v;
}

/** Kategori kustom yang dipakai di katalog (unik tanpa peduli huruf, terurut). */
export function customCategories(fonts = [], extra = []) {
  const seen = new Map();
  for (const c of [...fonts.map((f) => f.category), ...extra]) {
    const n = normalizeCategory(c);
    if (!n || presetCategory(n)) continue;
    const k = n.toLowerCase();
    if (!seen.has(k)) seen.set(k, n);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** Preset + kategori kustom yang sedang dipakai. */
export function listCategories(fonts = []) {
  return [...PRESET_CATEGORIES, ...customCategories(fonts)];
}

/** Label tampilan sesuai bahasa aktif; kategori kustom tampil apa adanya. */
export function categoryLabel(c, t) {
  if (!c) return '—';
  const p = presetCategory(c);
  return p ? t(`category.${categoryKey(p)}`) : c;
}

/** Tebakan kategori untuk font baru hasil upload (dari nama family/subfamily). */
export function guessCategoryFromName(text) {
  const s = String(text ?? '').toLowerCase();
  if (/\b(mono|monospace|code|typewriter)\b/.test(s)) return 'Monospace';
  if (/blackletter|fraktur|gothic text|textura/.test(s)) return 'Blackletter';
  if (/\bslab\b/.test(s)) return 'Slab Serif';
  if (/brush|marker/.test(s)) return 'Brush';
  if (/hand|handwrit|\bpen\b/.test(s)) return 'Handwritten';
  if (/script|calligraph|signature/.test(s)) return 'Script';
  if (/grunge|rough|distress|grit/.test(s)) return 'Grunge';
  if (/ornament|deco|dingbat|outline|inline|stencil/.test(s)) return 'Decorative';
  if (/\bsans\b/.test(s)) return 'Sans';
  if (/serif/.test(s)) return 'Serif';
  if (/display|poster|headline/.test(s)) return 'Display';
  return DEFAULT_CATEGORY;
}
