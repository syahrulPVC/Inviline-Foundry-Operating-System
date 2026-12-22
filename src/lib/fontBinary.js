/**
 * fontBinary — fungsi murni untuk key/URL file font, pemeriksaan isi file, dan koreksi metrik.
 * Tanpa DOM & tanpa storage agar bisa diuji di Node (npm run check:fonts).
 */
import standards from '../data/glyphStandards.json' with { type: 'json' };

const SCHEME = 'foundry-font:';

/** Error pemuatan font: `reason` = kode registry, `info` = konteks tambahan (sumber, ukuran, …). */
export const fontError = (reason, message, info = {}) => Object.assign(new Error(message), { reason, info });

/**
 * URL internal file milik sebuah style: `foundry-font:<fontId>%3A<styleId>?v=<releaseId>`.
 * Hanya kunci cache/identitas — bukan path Storage. Versi rilis ikut agar unggah ulang membuat kunci baru.
 */
export function catalogFontUrl(style) {
  if (!style?.binary_key) return null;
  return `${SCHEME}${encodeURIComponent(style.binary_key)}?v=${encodeURIComponent(style.latest_release_id ?? '')}`;
}

/** URL internal → binary_key; null untuk URL biasa. Melempar INVALID_KEY bila tidak bisa dibaca. */
export function binaryKeyOf(url) {
  if (!url.startsWith(SCHEME)) return null;
  let key = '';
  try {
    key = decodeURIComponent(url.slice(SCHEME.length).split('?')[0]);
  } catch {
    /* %-encoding rusak → key kosong */
  }
  if (!key.trim()) throw fontError('INVALID_KEY', `Unreadable font key: ${url}`);
  return key;
}

/** binary_key `<fontId>:<styleId>` → bagiannya; null untuk format lain (mis. data v1 tanpa styleId). */
export function splitBinaryKey(key) {
  const [fontId, styleId, ...rest] = String(key ?? '').split(':');
  return fontId && styleId && !rest.length ? { fontId, styleId } : null;
}

const SIGNATURES = ['\x00\x01\x00\x00', 'OTTO', 'true', 'ttcf', 'wOF2', 'wOFF'];

/** Pemeriksaan murah sebelum file diserahkan ke browser: null = layak dicoba, selain itu kode alasan. */
export function checkFontBuffer(buffer) {
  if (!buffer?.byteLength) return 'EMPTY_FILE';
  if (buffer.byteLength < 12) return 'NOT_A_FONT';
  return SIGNATURES.includes(String.fromCharCode(...new Uint8Array(buffer, 0, 4))) ? null : 'NOT_A_FONT';
}

/** Metrik baris tetap untuk thumbnail: posisi teks tidak bergantung pada metrik vertikal di file. */
export const THUMB_METRICS = { ascentOverride: '90%', descentOverride: '30%', lineGapOverride: '0%' };

/**
 * Koreksi metrik untuk specimen Inspector, hanya bila usWin* tidak masuk akal
 * (batas `winMetricMaxRatio`, sama dengan error X-Ray METRIC_WIN_HUGE).
 * Windows memakai usWinAscent/Descent untuk tinggi baris; nilai seperti 59624 pada UPM 1000
 * mendorong teks puluhan baris ke bawah sehingga kotaknya terlihat kosong. Selain itu file apa adanya.
 */
export function specimenMetrics(metrics) {
  const { upm, win_ascent: wa, win_descent: wd, ascender, descender } = metrics ?? {};
  const max = standards.winMetricMaxRatio * upm;
  if (!upm || !(wa > max || wd > max)) return {};
  if (!(ascender > 0 && ascender <= max && descender <= 0 && descender >= -max)) return THUMB_METRICS;
  return { ascentOverride: `${(ascender / upm) * 100}%`, descentOverride: `${(-descender / upm) * 100}%`, lineGapOverride: '0%' };
}

/**
 * Apakah salinan IndexedDB tertinggal dari rilis terakhir? (perangkat lain mengunggah file perbaikan)
 * @param {{ buffer: ArrayBuffer, releaseId?: string }} stored
 * @param {{ id: string, file_size: number|string }[]} releases  rilis upload style ini, terbaru dulu
 */
export function isStaleCopy(stored, releases) {
  const [latest] = releases;
  if (!latest) return false;
  if (stored.releaseId) return stored.releaseId !== latest.id;
  // Salinan lama tanpa penanda rilis: perbaikan metrik bisa berukuran sama, jadi > 1 rilis dianggap ragu.
  return releases.length > 1 || (latest.file_size != null && Number(latest.file_size) !== stored.buffer.byteLength);
}
