/**
 * Saran bentuk untuk glyph yang kurang — logika murni, dihitung dari `detector_report.sets`,
 * jadi berlaku juga untuk setoran lama. Diuji oleh `scripts/test-sketch-detector.mjs`.
 */
import { glyphNameOf, SET_DEFS } from './sketchDefs.js';

/** Kode aksen (kombinasi Unicode) → id; juga urutan tampil. */
const MARKS = {
  '\u0300': 'grave', '\u0301': 'acute', '\u0302': 'circumflex', '\u0303': 'tilde', '\u0308': 'dieresis', '\u030a': 'ring', '\u0327': 'cedilla',
  '\u0304': 'macron', '\u0306': 'breve', '\u0307': 'dotaccent', '\u030b': 'hungarumlaut', '\u030c': 'caron', '\u0328': 'ogonek',
};
/** Unicode menyebutnya cedilla / caron, tetapi bentuk yang lazim digambar berbeda. */
const DRAWN_AS = { ...Object.fromEntries([...'ĢĶķĻļŅņŖŗ'].map((c) => [c, 'commabelow'])), ģ: 'commaturned', ď: 'caronslim', ľ: 'caronslim', Ľ: 'caronslim', ť: 'caronslim' };
export const MARK_IDS = [...Object.values(MARKS), 'commabelow', 'commaturned', 'caronslim'];

/** Glyph yang bukan huruf + aksen → kunci i18n `glyphtip.<kode heksa>`. */
export const SHAPE_CHARS = [...'ÆæÐðØøÞþßĐđĦħıŁłŊŋŒœŦŧ$€£¥¢₩₹₽₺₿+−×÷=≠≤≥±≈∞√∂∑∏∫'];
export const tipCode = (ch) => ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');

/** Set yang dihitung dari sufiks nama → kunci i18n `submissions.sethint_<id>` + contoh nama ekspor. */
export const SUFFIX_EXAMPLES = {
  calt_or_ss: 'a.ss01', calt_basic: 'a.calt', alt: 'a.alt', ss01: 'a.ss01', ss02: 'a.ss02', ss03: 'a.ss03', swash_sets: 'A.swsh',
  contextual_tails: 'a.fina', tabular_nums: 'zero.tnum', small_caps: 'a.smcp', zero_slash: 'zero.zero',
};

/** Cara membentuk satu glyph: huruf dasar + aksen, bentuk khusus, ligatur, atau digambar biasa. */
export function shapeOf(ch) {
  const name = glyphNameOf(ch);
  if ([...ch].length > 1) return { ch, name, kind: 'liga' };
  if (SHAPE_CHARS.includes(ch)) return { ch, name, kind: 'shape' };
  const [base, mark, ...rest] = [...ch.normalize('NFD')];
  if (!MARKS[mark] || rest.length) return { ch, name, kind: 'plain' };
  // Titik i / j diganti aksennya; ogonek ada di bawah, jadi titiknya tetap.
  const dotless = mark === '\u0328' ? null : { i: 'ı', j: 'ȷ' }[base];
  return { ch, name, kind: 'mark', base: dotless ?? base, mark: DRAWN_AS[ch] ?? MARKS[mark] };
}

/**
 * Set yang belum lengkap → saran, set penahan tier lebih dulu. Glyph dengan aksen yang sama
 * dikelompokkan, karena satu aksen cukup digambar sekali.
 */
export function suggestGlyphs(report) {
  const held = report.blocked?.sets ?? [];
  const order = (g) => (g.kind === 'mark' ? 1 + MARK_IDS.indexOf(g.mark) : 0);
  return report.sets
    .filter((s) => (s.status === 'PARTIAL' || s.status === 'MISSING') && SET_DEFS[s.id])
    .map((s) => ({
      id: s.id,
      blocking: held.includes(s.id),
      need: s.total - s.found,
      example: SUFFIX_EXAMPLES[s.id] ?? null,
      glyphs: s.missing.map(shapeOf).sort((a, b) => order(a) - order(b)),
    }))
    .sort((a, b) => b.blocking - a.blocking);
}
