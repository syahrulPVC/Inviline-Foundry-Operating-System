/** Uji catatan X-Ray untuk usWinAscent/usWinDescent dan pemeriksaan ala MyFonts. Font uji: Inter dari @fontsource (tabel OS/2 diubah di memori) & font kotak buatan opentype.js. Jalankan: npm run check:xray */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import opentype from 'opentype.js';
import decompress from 'woff2-encoder/decompress';
import { familyGaps, fontCaps, FOUNDRY_CHARS, nonLatin, sketchFoundry } from '../src/services/foundryCheck.js';
import { glyphNameOf } from '../src/services/sketchDefs.js';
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

// --- Pemeriksaan ala MyFonts ---
assert.equal(FOUNDRY_CHARS.length, 186);
assert.equal(new Set(FOUNDRY_CHARS).size, 186);

/** Font kotak: `drop` tidak digambar, `noCode` digambar tanpa Unicode, `box` = [kiri, kanan] per huruf. */
async function boxFont({ drop = '', noCode = '', box = {}, style = 'Regular', double = false } = {}) {
  const glyph = (name, unicode, [left, right] = [50, 50]) => {
    const path = new opentype.Path();
    path.moveTo(left, 0);
    path.lineTo(left + 400, 0);
    path.lineTo(left + 400, 700);
    path.lineTo(left, 700);
    path.close();
    return new opentype.Glyph({ name, unicode, advanceWidth: left + 400 + right, path });
  };
  const glyphs = [new opentype.Glyph({ name: '.notdef', unicode: 0, advanceWidth: 500, path: new opentype.Path() }), new opentype.Glyph({ name: 'space', unicode: 32, advanceWidth: 250, path: new opentype.Path() })];
  for (const c of FOUNDRY_CHARS) {
    if (drop.includes(c)) continue;
    const g = glyph(glyphNameOf(c), noCode.includes(c) ? undefined : c.codePointAt(0), box[c]);
    if (double && /[A-Z]/.test(c)) g.addUnicode(c.toLowerCase().codePointAt(0));
    glyphs.push(g);
  }
  const font = new opentype.Font({ familyName: 'Box', styleName: style, unitsPerEm: 1000, ascender: 800, descender: -200, glyphs });
  const { summary, codepoints } = await runFontXray(font.toArrayBuffer(), `Box-${style}.otf`);
  return { ...summary.foundry, name: `Box-${style}`, family: summary.metadata.family, codepoints, codes: summary.notes.filter((n) => /^(FOUNDRY_\w+|SIDE_BEARING)$/.test(n.code)).map((n) => `${n.level}:${n.code}`) };
}
const full = await boxFont();
assert.deepEqual([full.charset.missing, full.charset.unusual, full.bearings.off, full.codes], [[], [], [], []]);
assert.equal(full.bearings.checked, 18);

// Kasus CuppyFunny di MyFonts: 22 karakter hilang + H tidak di tengah; æ punya glyph tetapi tanpa Unicode.
const cuppy = 'ıøœšßÆØŒŠ•"\'‘’‚“”„†©®§°|';
const bad2 = await boxFont({ drop: cuppy, noCode: 'æ', box: { H: [20, 90], X: [40, 70], O: [50, 58] } });
assert.deepEqual([...bad2.charset.missing].sort(), [...cuppy].sort());
assert.deepEqual(bad2.charset.unusual, ['æ']);
assert.deepEqual(bad2.bearings.off, [{ char: 'H', left: 20, right: 90 }]); // X tepat 3% & O tepat 0,8% UPM: masih diterima
assert.deepEqual((await boxFont({ box: { H: [1, 11] } })).bearings.off, [{ char: 'H', left: 1, right: 11 }]); // CuppyFunny-Regular asli
assert.deepEqual(bad2.codes, ['warn:FOUNDRY_CHARSET', 'warn:SIDE_BEARING']);

const italic = await boxFont({ style: 'Italic', box: { H: [20, 200] } });
assert.deepEqual([italic.bearings.skipped, italic.bearings.off], [true, []]);

// Sketch: dari nama glyph; tanpa nama yang dikenali tidak dinilai.
assert.deepEqual(sketchFoundry(FOUNDRY_CHARS.map(glyphNameOf)).charset.missing, []);
assert.deepEqual(sketchFoundry(FOUNDRY_CHARS.filter((c) => !'æ†'.includes(c))).charset.missing, ['æ', '†']);
assert.equal(sketchFoundry(['Artboard 1', '']), null);

// Mata uang, all-caps & double-mapping.
const AZ = 'abcdefghijklmnopqrstuvwxyz';
const noMoney = await boxFont({ drop: '€¢' });
assert.deepEqual([noMoney.currency, noMoney.codes], [['€', '¢'], ['warn:FOUNDRY_CURRENCY', 'warn:FOUNDRY_CHARSET']]);
assert.equal(full.caps, null);
assert.deepEqual((await boxFont({ drop: AZ })).caps, { state: 'empty' });
const doubled = await boxFont({ drop: AZ, double: true });
assert.deepEqual(doubled.caps, { state: 'double', chars: [...AZ] });
assert.ok(doubled.codes.includes('warn:FOUNDRY_DOUBLE_MAPPED'));
assert.equal(fontCaps(() => 0), null);
assert.deepEqual(sketchFoundry([...AZ.toUpperCase()]).caps, { state: 'empty' });

// Family: karakter yang ada di font lain; family tunggal tidak dibandingkan.
const bold = await boxFont({ style: 'Bold', drop: 'ž€' });
assert.deepEqual(familyGaps([full, bold]), [{ family: 'Box', size: 2, gaps: [{ name: 'Box-Bold', missing: ['ž', '€'] }] }]);
assert.deepEqual(familyGaps([full, { ...bold, family: 'Lain' }]), []);

// Non-Latin.
const arabic = Array.from({ length: 28 }, (_, i) => 0x627 + i);
assert.deepEqual(nonLatin(arabic), { scripts: ['Arabic'], latin: false });
assert.equal(nonLatin([...arabic, 65]).latin, true);
assert.equal(nonLatin(full.codepoints), null);

console.log('X-Ray OK — usWinAscent/usWinDescent, karakter minimum & bantalan samping.');
