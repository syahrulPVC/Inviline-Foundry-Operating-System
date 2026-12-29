/**
 * Standar glyph versi demo per jenis font & tier. Nilai awal ada di sini; perubahan Lead/Admin
 * tersimpan di `font_guidelines_rules.preview_spec.demo` = { glyphs, sets } dan terbaca semua peran.
 */
import { labelOf, SET_DEFS, submissionError } from './sketchDefs.js';

/** Set khusus demo; sisanya memakai definisi set yang sama dengan versi penuh. */
const DEMO_DEFS = {
  letters_core: { label: 'A–Z a–z', chars: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'] },
  digits_core: { label: '0–9', chars: [...'0123456789'] },
  punct_basic: { label: "Basic punctuation · . , ! ? ' - &", chars: [...".,!?'-&"] },
};
const defOf = (id) => DEMO_DEFS[id] ?? SET_DEFS[id];
export const demoLabel = (id) => DEMO_DEFS[id]?.label ?? labelOf(id);

/** Pilihan set untuk demo huruf; `core_slots` hanya untuk icon. */
export const DEMO_SETS = ['letters_core', 'digits_core', 'punct_basic', 'punct_core', 'brackets_core', 'currency_core', 'liga_basic', 'ss01', 'zero_slash', 'latin1_supplement'];
export const demoSetsFor = (category) => (category === 'icon' ? ['core_slots'] : DEMO_SETS);

const L = 'letters_core';
const D = 'digits_core';
const [LITE, STANDARD, FULL] = [[L, 'punct_basic'], [L, D, 'punct_basic'], [L, D, 'punct_core']];
/** Naik bertahap: makin tinggi tier, makin banyak yang bisa dicoba, tetapi aksen & fitur utama tetap di versi penuh. */
const DEFAULTS = {
  // Font teks: angka sejak Lite, karena dicoba dalam paragraf dan harga.
  text: { lite: STANDARD, standard: FULL, pro: [...FULL, 'currency_core'], extended: [...FULL, 'currency_core', 'brackets_core'] },
  display: { lite: LITE, standard: STANDARD, pro: FULL, extended: [...FULL, 'currency_core'] },
  // Script & tulisan tangan: Pro ke atas memberi contoh sambungan huruf.
  script: { lite: LITE, standard: STANDARD, pro: [...FULL, 'liga_basic'], extended: [...FULL, 'liga_basic', 'ss01'] },
  // Monospace tidak bisa dicoba untuk kode tanpa angka & kurung.
  mono: { lite: [...STANDARD, 'brackets_core'], standard: [...FULL, 'brackets_core'], pro: [...FULL, 'brackets_core', 'zero_slash'], extended: [...FULL, 'brackets_core', 'zero_slash', 'currency_core'] },
};
const KIND = { sans_serif: 'text', serif: 'text', slab_serif: 'text', script: 'script', handwritten: 'script', brush: 'script', monospace: 'mono' };
const ICON_COUNT = { lite: 10, standard: 20, pro: 30, extended: 40 };

/** Karakter unik dalam set demo (tanpa ligatur & alternate, yang bukan satu karakter). */
export const demoChars = (sets) => [...new Set(sets.flatMap((id) => defOf(id)?.chars ?? []))];
export const demoSize = (sets) => demoChars(sets).length + sets.reduce((n, id) => n + (defOf(id)?.ligatures?.length ?? defOf(id)?.min ?? 0), 0);

export function defaultDemo({ category, tier }) {
  if (category === 'icon') return { glyphs: ICON_COUNT[tier], sets: ['core_slots'] };
  const sets = DEFAULTS[KIND[category] ?? 'display'][tier];
  return { glyphs: demoSize(sets), sets };
}

export function readDemo(rule) {
  const d = rule.preview_spec?.demo;
  return Number.isInteger(d?.glyphs) && d.glyphs > 0 && Array.isArray(d.sets) && d.sets.length ? { glyphs: d.glyphs, sets: d.sets } : defaultDemo(rule);
}

/** Set versi penuh yang tidak (seluruhnya) ada di demo. ASCII dipecah supaya huruf yang sudah ada tidak ikut disebut. */
export function withheldSets(rule, demo) {
  const have = new Set(demoChars(demo.sets));
  const ids = [...rule.required_sets, ...rule.recommended_sets].flatMap((id) => (id === 'ascii_core' ? ['letters_core', 'digits_core'] : [id]));
  return [...new Set(ids)].filter((id) => !demo.sets.includes(id) && !defOf(id)?.chars?.every((c) => have.has(c)));
}

/** Label set yang ditahan; bila sebagian kecil saja yang kurang, sebutkan karakternya. */
export function withheldLabel(id, demo) {
  const have = new Set(demoChars(demo.sets));
  const all = defOf(id)?.chars ?? [];
  const rest = all.filter((c) => !have.has(c));
  return rest.length < all.length && rest.length <= 12 ? `${demoLabel(id)}: ${rest.join(' ')}` : demoLabel(id);
}

/** Demo minimal berisi satu set, tidak lebih kecil dari isi setnya, dan lebih kecil dari versi penuh. */
export function checkDemo(demo, minGlyphs) {
  if (!demo.sets.length || !Number.isInteger(demo.glyphs) || demo.glyphs < Math.max(1, demoSize(demo.sets)) || demo.glyphs >= minGlyphs) throw submissionError('DEMO_RANGE', { min: Math.max(1, demoSize(demo.sets)), max: minGlyphs - 1 });
  return demo;
}
