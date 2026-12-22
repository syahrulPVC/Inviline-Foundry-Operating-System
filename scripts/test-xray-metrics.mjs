/** Uji catatan X-Ray untuk usWinAscent/usWinDescent. Font uji: Inter dari @fontsource, tabel OS/2 diubah di memori. Jalankan: npm run check:xray */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import decompress from 'woff2-encoder/decompress';
import { runFontXray } from '../src/workers/fontXrayWorker.js';

const woff2 = readFileSync(new URL('../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', import.meta.url));
const sfnt = await decompress(woff2);

/** Salinan font dengan usWin* tertentu (offset 74/76 di tabel OS/2). */
function withWin(ascent, descent) {
  const bytes = Uint8Array.from(sfnt);
  const v = new DataView(bytes.buffer);
  for (let i = 0; i < v.getUint16(4); i++) {
    const rec = 12 + i * 16;
    if (String.fromCharCode(...bytes.subarray(rec, rec + 4)) !== 'OS/2') continue;
    const at = v.getUint32(rec + 8);
    v.setUint16(at + 74, ascent);
    v.setUint16(at + 76, descent);
    return bytes.buffer;
  }
  throw new Error('OS/2 tidak ditemukan');
}

async function xray(ascent, descent) {
  const { summary } = await runFontXray(withWin(ascent, descent), 'Test.ttf');
  assert.equal(summary.metrics.win_ascent, ascent);
  const win = summary.notes.filter((n) => n.code.startsWith('METRIC_WIN_'));
  return { status: summary.status, codes: win.map((n) => `${n.level}:${n.code}`), win, upm: summary.metrics.upm };
}

const { upm, status, codes } = await xray(2000, 600);
assert.deepEqual([status, codes], ['PASS', []]);

// Batas tepat 2× UPM masih diterima.
assert.deepEqual((await xray(2 * upm, 2 * upm)).codes, []);
assert.deepEqual((await xray(2 * upm + 1, 600)).codes, ['error:METRIC_WIN_HUGE']);
assert.deepEqual((await xray(2000, 2 * upm + 1)).codes, ['error:METRIC_WIN_HUGE']);

// Nilai INV-121: FAIL, dan descent 0 ikut dicatat.
const bad = await xray(59624, 0);
assert.equal(bad.status, 'FAIL');
assert.deepEqual(bad.codes, ['error:METRIC_WIN_HUGE', 'warn:METRIC_WIN_ZERO']);
assert.deepEqual(bad.win[0].params, { win_ascent: 59624, win_descent: 0, max: 2 * upm });
assert.equal(bad.win[1].params.fields, 'usWinDescent');

assert.deepEqual((await xray(0, 600)).codes, ['warn:METRIC_WIN_ZERO']);
assert.deepEqual((await xray(100, 600)).codes, ['warn:METRIC_WIN_CLIP']);

console.log('X-Ray metrik OK — usWinAscent/usWinDescent.');
