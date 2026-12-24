/**
 * Pemeriksaan ala validator MyFonts (Monotype Foundry Platform): kumpulan karakter minimum & bantalan samping.
 * Logika murni; dipakai Sketch Detector dan X-Ray. Data: `foundryMinimum` & `sideBearing` di `src/data/glyphStandards.json`.
 */
import standards from '../data/glyphStandards.json' with { type: 'json' };
import { glyphNameOf, indexNames } from './sketchDefs.js';

export const FOUNDRY_CHARS = [...standards.foundryMinimum.chars];
/** Jumlah resmi MyFonts. Tabelnya hanya menampilkan 182, jadi sisanya tidak bisa diperiksa. */
export const FOUNDRY_OFFICIAL = standards.foundryMinimum.official;

/** Sketch: karakter minimum yang belum terbaca. null bila tidak ada nama yang dikenali (ikon, artboard tanpa nama). */
export function sketchCharset(names) {
  const index = indexNames(names);
  if (!index.recognized) return null;
  return { total: FOUNDRY_CHARS.length, missing: FOUNDRY_CHARS.filter((c) => !index.chars.has(c)), unusual: [] };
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
 * @param boxOf (karakter) => { left, right } dalam unit font, atau null bila glyph tidak ada
 */
export function sideBearings(boxOf, upm, { italic = false } = {}) {
  if (italic) return { skipped: true, checked: 0, off: [] };
  const boxes = [...standards.sideBearing.chars].map((char) => ({ char, ...boxOf(char) })).filter((b) => Number.isFinite(b.left) && Number.isFinite(b.right));
  return {
    skipped: false,
    checked: boxes.length,
    off: boxes.filter((b) => Math.abs(b.left - b.right) > upm * standards.sideBearing.maxDelta).map(({ char, left, right }) => ({ char, left: Math.round(left), right: Math.round(right) })),
  };
}
