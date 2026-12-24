/**
 * Pemeriksaan ala validator MyFonts (Monotype Foundry Platform): kumpulan karakter minimum & bantalan samping.
 * Logika murni; dipakai Sketch Detector dan X-Ray. Data: `foundryMinimum` & `sideBearing` di `src/data/glyphStandards.json`.
 */
import standards from '../data/glyphStandards.json' with { type: 'json' };
import { glyphNameOf, indexNames, SET_DEFS } from './sketchDefs.js';

export const FOUNDRY_CHARS = SET_DEFS.myfonts_minimum.chars;

/** Simbol mata uang yang ketiadaannya sering membuat font ditolak MyFonts. */
export const CURRENCY = [...'$€¥£¢'];
const UPPER = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const LOWER = UPPER.map((c) => c.toLowerCase());

/** Font all-caps: kapital lengkap, tetapi tidak satu pun huruf kecil terisi. */
const capsOnly = (has) => UPPER.every(has) && !LOWER.some(has);

/** Sketch: { charset, currency, caps } dari nama glyph. null bila tidak ada nama yang dikenali (ikon, artboard tanpa nama). */
export function sketchFoundry(names) {
  const index = indexNames(names);
  if (!index.recognized) return null;
  const has = (c) => index.chars.has(c);
  return {
    charset: { total: FOUNDRY_CHARS.length, missing: FOUNDRY_CHARS.filter((c) => !has(c)), unusual: [] },
    currency: CURRENCY.filter((c) => !has(c)),
    caps: capsOnly(has) ? { state: 'empty' } : null,
  };
}

/**
 * Font all-caps. `double` = huruf kecil menunjuk glyph kapital yang sama (double-mapping): validator MyFonts
 * tetap menandainya hilang, dan font ditolak bila tidak diberi catatan untuk reviewer.
 * @param indexOf (karakter) => nomor glyph berkontur, atau 0
 */
export function fontCaps(indexOf) {
  if (capsOnly((c) => indexOf(c) > 0)) return { state: 'empty' };
  const chars = LOWER.filter((c) => indexOf(c) > 0 && indexOf(c) === indexOf(c.toUpperCase()));
  return chars.length ? { state: 'double', chars } : null;
}

const NON_LATIN = ['Arabic', 'Hebrew', 'Han', 'Hiragana', 'Katakana', 'Hangul', 'Thai', 'Devanagari', 'Bengali', 'Tamil', 'Javanese', 'Balinese', 'Sundanese'].map((name) => ({ name, re: new RegExp(`\\p{Script=${name}}`, 'u') }));
/** Minimal karakter agar sebuah aksara dianggap bagian dari rancangan font. */
const MIN_SCRIPT = 20;
/** Aksara non-Latin di font, dan apakah A–Z a–z ikut tersedia. null = font Latin biasa. */
export function nonLatin(codepoints) {
  const chars = codepoints.map((cp) => String.fromCodePoint(cp));
  const scripts = NON_LATIN.filter(({ re }) => chars.filter((c) => re.test(c)).length >= MIN_SCRIPT).map((s) => s.name);
  if (!scripts.length) return null;
  const own = new Set(chars);
  return { scripts, latin: [...UPPER, ...LOWER].some((c) => own.has(c)) };
}

/** Tambahan yang disarankan MyFonts, lewat fitur OpenType. */
export const EXTRAS = { numerals: ['lnum', 'onum', 'tnum', 'pnum', 'sups', 'subs', 'numr', 'dnom', 'frac'], small_caps: ['smcp', 'c2sc'], ligatures: ['liga', 'dlig'], case: ['case'] };
/** → [{ id, tags }]; `tags` kosong = belum ada di font. */
export const fontExtras = (tags) => Object.entries(EXTRAS).map(([id, list]) => ({ id, tags: list.filter((t) => tags.includes(t)) }));

/**
 * Font satu family seharusnya berisi karakter yang sama.
 * @param fonts [{ name, family, codepoints }] → [{ family, size, gaps: [{ name, missing }] }] untuk family berisi ≥ 2 file
 */
export function familyGaps(fonts) {
  const groups = fonts.reduce((m, f) => m.set(f.family, [...(m.get(f.family) ?? []), f]), new Map());
  return [...groups].filter(([family, list]) => family && list.length > 1).map(([family, list]) => {
    // Spasi dan karakter kontrol tidak terlihat, jadi tidak dilaporkan.
    const all = [...new Set(list.flatMap((f) => f.codepoints))].filter((cp) => !/[\p{C}\p{Z}]/u.test(String.fromCodePoint(cp))).sort((a, b) => a - b);
    const gaps = list.map((f) => {
      const own = new Set(f.codepoints);
      return { name: f.name, missing: all.filter((cp) => !own.has(cp)).map((cp) => String.fromCodePoint(cp)) };
    });
    return { family, size: list.length, gaps: gaps.filter((g) => g.missing.length) };
  });
}

/**
 * Font: `missing` = tidak ada atau kosong; `unusual` = glyph-nya ada (dikenali dari namanya) tetapi tidak
 * dipasangi Unicode yang benar, jadi tidak muncul saat diketik.
 * @param hasChar (karakter) => ada di cmap & berkontur
 * @param inkedNames Set nama glyph yang berkontur
 */
export function fontCharset(hasChar, inkedNames) {
  const absent = FOUNDRY_CHARS.filter((c) => !hasChar(c));
  const named = (c) => inkedNames.has(glyphNameOf(c)) || inkedNames.has(`uni${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
  return { total: FOUNDRY_CHARS.length, missing: absent.filter((c) => !named(c)), unusual: absent.filter(named) };
}

/**
 * Huruf simetris seharusnya berada di tengah kotaknya: beda bantalan kiri & kanan maksimal `maxDelta` × UPM.
 * H dan O memakai `strictDelta`: di 51 font rujukan selisihnya ≤ 0,4%, dan MyFonts menandai H yang selisihnya 1% (CuppyFunny).
 * @param boxOf (karakter) => { left, right } dalam unit font, atau null bila glyph tidak ada
 */
export function sideBearings(boxOf, upm, { italic = false } = {}) {
  if (italic) return { skipped: true, checked: 0, off: [] };
  const { chars, maxDelta, strict, strictDelta } = standards.sideBearing;
  const boxes = [...chars].map((char) => ({ char, ...boxOf(char) })).filter((b) => Number.isFinite(b.left) && Number.isFinite(b.right));
  return {
    skipped: false,
    checked: boxes.length,
    off: boxes.filter((b) => Math.abs(b.left - b.right) > upm * (strict.includes(b.char) ? strictDelta : maxDelta)).map(({ char, left, right }) => ({ char, left: Math.round(left), right: Math.round(right) })),
  };
}
