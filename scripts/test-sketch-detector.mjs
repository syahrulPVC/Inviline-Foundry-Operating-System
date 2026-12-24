// Uji logika murni Sketch Detector v1: nama glyph, set wajib, tier/flag, artboard kosong, path.
import assert from 'node:assert/strict';
import { shapeOf, SUFFIX_EXAMPLES, suggestGlyphs } from '../src/services/glyphGuide.js';
import { assign, readAlternates, readLigatures } from '../src/services/glyphReader.js';
import { SET_DEFS, TIERS, checkSet, classifyFiles, dedupeArtboardFiles, evaluateTier, findShapes, hasInk, indexNames, parseGlyphName, planUploads, readSheet, rulesFor, submissionPrefix } from '../src/services/sketchDefs.js';

const char = (n, o) => parseGlyphName(n, o)?.char ?? null;
assert.equal(char('A'), 'A');
assert.equal(char('Aacute'), 'Á');
assert.equal(char('uni00C1'), 'Á');
assert.equal(char('gcommaaccent'), 'ģ');
assert.equal(char('Leminew_Aacute'), 'Á');
assert.equal(char('Leminew-A@2x'), 'A');
assert.equal(char('Artboard 1'), null, 'nomor artboard bukan angka');
assert.equal(char('1'), '1');
assert.equal(char('1', { numbered: true }), null);
assert.equal(char('uniD800'), null);
assert.equal(char('a.ss01'), null, 'alternate bukan karakter dasar');
assert.equal(char('constructor'), null);
assert.equal(parseGlyphName('f_i').liga, 'fi');
assert.equal(parseGlyphName('Leminew_f_i').liga, 'fi');

const LATIN1 = SET_DEFS.latin1_supplement.chars;
const EXT = SET_DEFS.latin_extended.chars;
assert.equal(LATIN1.length, 62);
assert.equal(checkSet('latin1_supplement', indexNames(LATIN1)).status, 'OK');
assert.equal(checkSet('latin1_supplement', indexNames(LATIN1.slice(1))).status, 'PARTIAL');
assert.equal(checkSet('core_slots', indexNames([])).status, 'MANUAL');
assert.equal(checkSet('liga_basic', indexNames(['f_i', 'fl'])).status, 'OK');
assert.equal(checkSet('zero_slash', indexNames(['zero.zero'])).status, 'OK');

// Ruleset `script` seperti di database.
const rule = (tier, min_glyphs, ...required_sets) => ({ category: 'script', tier, min_glyphs, required_sets });
const rules = rulesFor([
  rule('pro', 500, 'latin1_supplement', 'latin_extended', 'calt_or_ss'),
  rule('lite', 160, 'ascii_core', 'punct_core'),
  rule('extended', 750, 'latin_extended', 'currency_extended', 'swash_sets'),
  rule('standard', 300, 'ascii_core', 'punct_core', 'latin1_supplement', 'liga_basic'),
], 'script');
assert.deepEqual(rules.map((r) => r.tier), TIERS);
const ev = (count, names) => evaluateTier({ count, names, rules });

let r = ev(159, LATIN1);
assert.deepEqual([r.detected_tier, r.flags], [null, ['BELOW_MIN']]);
r = ev(160, []);
assert.deepEqual([r.detected_tier, r.flags], ['lite', []]);
r = ev(600, []);
assert.deepEqual([r.detected_tier, r.tier_by_count, r.flags, r.blocked.tier], ['lite', 'pro', ['TIER_UPGRADE_BLOCKED_MISSING_SET'], 'standard']);
r = ev(600, [...LATIN1, ...EXT]);
assert.deepEqual([r.detected_tier, r.blocked.sets], ['standard', ['calt_or_ss']]);
r = ev(600, [...LATIN1, ...EXT, 'a.ss01']);
assert.deepEqual([r.detected_tier, r.flags], ['pro', []]);
r = ev(800, [...LATIN1, ...EXT, 'a.calt']);
assert.equal(r.detected_tier, 'extended', 'set non-gating hanya dilaporkan');
assert.equal(r.sets.find((s) => s.id === 'swash_sets').status, 'MISSING');
assert.throws(() => evaluateTier({ count: 1, names: [], rules: [] }), { code: 'NO_RULES' });

// Artboard kosong / transparan
const px = (n, fill, dots = 0, dot = [0, 0, 0, 255]) => Uint8ClampedArray.from(Array.from({ length: n }, (_, i) => (i >= n - dots ? dot : fill)).flat());
assert.equal(hasInk(px(100, [0, 0, 0, 0])), false, 'transparan');
assert.equal(hasInk(px(100, [255, 255, 255, 255])), false, 'putih rata');
assert.equal(hasInk(px(100, [255, 255, 255, 255], 10)), true);
assert.equal(hasInk(px(100, [0, 0, 0, 0], 10, [255, 255, 255, 255])), true, 'glyph putih di atas transparan');

// Lembar glyph: kotak bentuk → glyph per bagian. Tinggi huruf 100, lebar 60, jarak 20.
const box = (x, y, w, h) => ({ x0: x, y0: y, x1: x + w, y1: y + h, area: w * h });
const line = (n, y) => Array.from({ length: n }, (_, i) => box(i * 80, y, 60, 100));
const labels = [{ text: 'LOWERCASE', y: 290 }, { text: 'UPPERCASE', y: 90 }, { text: 'PUNCTUATION', y: 490 }, { text: 'INTERNATIONAL', y: 690 }];
const lower = line(26, 300);
lower.splice(10, 1, box(800, 300, 20, 100), box(822, 300, 38, 100)); // k dua bagian
const punct = [
  box(0, 580, 20, 20), box(60, 580, 20, 20), box(88, 580, 20, 20), box(116, 580, 20, 20), // . …
  box(200, 540, 60, 15), box(200, 565, 60, 15), // =
  box(300, 500, 30, 100), box(350, 500, 30, 100), // ( )
];
const accented = [box(0, 740, 60, 100), box(20, 715, 20, 15), box(80, 740, 60, 100), box(80, 880, 60, 100)]; // Á A + baris kedua
const sheet = readSheet([box(0, 95, 2100, 3), ...line(26, 100), ...lower, ...punct, ...accented], { width: 2100, height: 1000, labels });
assert.deepEqual(sheet.sections.map((s) => [s.label, s.count]), [['UPPERCASE', 26], ['LOWERCASE', 26], ['PUNCTUATION', 5], ['INTERNATIONAL', 3]]);
assert.deepEqual(sheet.names.slice(0, 52), SET_DEFS.ascii_core.chars.slice(0, 52));
assert.ok(sheet.names.slice(52).every((n) => n === ''), 'glyph di luar A–Z a–z 0–9 tidak ditebak');
// Label garis bantu bukan judul bagian; garis bantu bukan glyph; reader dipilih dari label bagian.
const guides = [{ text: 'Ascender750', y: 725 }, { text: '-250', y: 745 }];
const read = { punct: (rows) => rows.flat().map(() => ({ name: '.' })), multi: (rows, h, own) => rows.flat().map(() => ({ name: own.size === 52 && h === 100 ? 'Á' : '' })) };
const auto = readSheet([box(900, 730, 500, 2), ...line(26, 100), ...lower, ...punct, ...accented], { width: 2100, height: 1000, labels: [...labels, ...guides], reader: read });
assert.deepEqual(auto.sections.map((s) => [s.count, s.read?.join('')]), [[26, undefined], [26, undefined], [5, '.....'], [3, 'ÁÁÁ']]);
// Titik-titik ï yang mengapit batang, dan `…` berjarak lebar.
const dotsRow = [box(0, 715, 20, 20), box(45, 715, 20, 20), box(25, 740, 15, 100), box(200, 820, 20, 20), box(250, 820, 20, 20), box(300, 820, 20, 20), box(500, 740, 60, 100)];
assert.deepEqual(readSheet(dotsRow, { width: 2100, height: 1000 }).sections.map((s) => s.count), [3]);
// Penugasan: satu karakter dipakai sekali; biaya di atas batas → tidak dikenali.
assert.deepEqual(assign([[0.1, 0.2], [0.1, 0.9], [0.8, 0.8]], 0.6), [1, 0, -1]);
// Alternates & ligatur: dibaca dari huruf lembar itu sendiri, walau garis datarnya dipanjangkan.
const draw = (rows, x0 = 0) => {
  const runs = [];
  rows.forEach((r, y) => { for (const m of r.matchAll(/#+/g)) for (let k = 0; k < 8; k += 1) runs.push({ x0: x0 + m.index * 8, x1: x0 + (m.index + m[0].length) * 8, y0: y * 8 + k }); });
  return { x0, x1: x0 + rows[0].length * 8, y0: 0, y1: rows.length * 8, runs, parts: 1 };
};
const SHAPES = { H: ['#...#', '#...#', '#####', '#...#', '#...#'], L: ['#....', '#....', '#....', '#....', '#####'], T: ['#####', '..#..', '..#..', '..#..', '..#..'] };
const own = new Map(Object.entries(SHAPES).map(([c, r]) => [c, { glyph: draw(r), baseline: 40 }]));
const wideH = ['#.........#', '#.........#', '###########', '#.........#', '#.........#'];
const blob = ['#.#.#.#', '.#.#.#.', '#.#.#.#', '.#.#.#.', '#.#.#.#'];
assert.deepEqual(readAlternates([[draw(wideH), draw(SHAPES.L, 200), draw(wideH, 400), draw(blob, 600)]], 40, own, '.alt').map((x) => x.name), ['H.alt', 'L.alt', 'H.alt2', '']);
assert.deepEqual(readLigatures([[draw(SHAPES.T.map((r, y) => r + SHAPES.H[y])), draw(SHAPES.T.map((r, y) => r + wideH[y]), 200), draw(blob, 400)]], 40, own).map((x) => x.name), ['T_H', 'T_H', '']);
assert.deepEqual(readAlternates([[draw(wideH)]], 40, new Map(), '.alt'), [{ name: '' }], 'tanpa A–Z lembar → tidak ditebak');
const edge = readSheet([...line(25, 100).map((b) => ({ ...b, x0: b.x0 + 5, x1: b.x1 + 5 })), box(2050, 100, 50, 100)], { width: 2100, height: 300, labels: [{ text: 'UPPERCASE', y: 90 }] });
assert.equal(edge.cut, 1, 'glyph di tepi lembar ditandai terpotong');
const suffixes = [];
const capture = { alt: (rows, h, o, sfx) => { suffixes.push(sfx); return rows.flat().map(() => ({ name: '' })); } };
for (const text of ['ALTERNATE UPPERCASE', 'STYLISTIC SET 2', 'ss03', 'SWASHES', 'CONTEXTUAL ALTERNATES']) readSheet(line(26, 100), { width: 2100, height: 300, labels: [{ text, y: 90 }], reader: capture });
assert.deepEqual(suffixes, ['.alt', '.ss02', '.ss03', '.swsh', '.calt'], 'label bagian → sufiks; alternates tidak dianggap A–Z utama');
const short = readSheet(line(25, 100), { width: 2100, height: 300, labels: [{ text: 'UPPERCASE', y: 90 }] });
assert.deepEqual([short.names.length, short.names.some(Boolean)], [25, false], 'jumlah tidak pas → tidak diberi nama');
assert.deepEqual(readSheet([], { width: 1, height: 1 }).names, []);
// 5×3: bentuk U (dua kaki tersambung di bawah) + satu bentuk terpisah
const grid = ['#.#.#', '#.#.#', '###.#'].join('');
const rgba = Uint8ClampedArray.from([...grid].flatMap((c) => [0, 0, 0, c === '#' ? 255 : 0]));
assert.deepEqual(findShapes(rgba, 5, 3).map((b) => [b.x0, b.x1, b.area]).sort(), [[0, 3, 7]], 'bentuk < 4 piksel diabaikan');

// File & path
const f = (name, size = 1) => ({ name, size });
assert.throws(() => classifyFiles([f('Leminew.otf')]), { code: 'FONT_FILE' });
assert.throws(() => classifyFiles([f('names.txt')]), { code: 'NO_ARTBOARDS' });
assert.throws(() => classifyFiles([f('a.ai'), f('b.ai')]), { code: 'MULTIPLE_AI' });
assert.deepEqual(dedupeArtboardFiles([f('A.png'), f('A.svg'), f('B.png')]).map((x) => x.file.name), ['A.svg', 'B.png']);
const prefix = submissionPrefix('uid', 'sid', 2);
assert.equal(prefix, 'submissions/uid/sid/v2/');
const paths = planUploads(prefix, { ai: f('../../fonts/x.ai'), names: null, artboards: [f('É.svg'), f('È.svg')] }).map((p) => p.path);
assert.equal(new Set(paths).size, 3);
for (const p of paths) assert.ok(p.startsWith(prefix) && !p.includes('..'), p);

// Saran glyph: nama ekspor yang ditampilkan harus dikenali lagi oleh detector.
for (const [id, def] of Object.entries(SET_DEFS)) {
  for (const c of def.chars ?? []) assert.equal(char(shapeOf(c).name), c, `${id}: ${c} → ${shapeOf(c).name}`);
  for (const c of def.ligatures ?? []) assert.equal(parseGlyphName(shapeOf(c).name).liga, c);
  if (def.suffix) assert.ok(checkSet(id, indexNames([SUFFIX_EXAMPLES[id]])).found, `contoh nama ${id}`);
}
for (const c of [...LATIN1, ...EXT]) assert.notEqual(shapeOf(c).kind, 'plain', `cara membentuk ${c}`);
assert.deepEqual(shapeOf('ì'), { ch: 'ì', name: 'igrave', kind: 'mark', base: 'ı', mark: 'grave' });
assert.deepEqual(['į', 'ģ', 'ď', 'ç', 'ņ'].map((c) => [shapeOf(c).base, shapeOf(c).mark]), [['i', 'ogonek'], ['g', 'commaturned'], ['d', 'caronslim'], ['c', 'cedilla'], ['n', 'commabelow']]);
r = ev(600, [...LATIN1.filter((c) => !'Þßþ'.includes(c)), 'fi']);
assert.deepEqual(suggestGlyphs(r).slice(0, 1).map((s) => [s.id, s.blocking, s.need, s.glyphs.map((g) => g.name)]), [['latin1_supplement', true, 3, ['Thorn', 'germandbls', 'thorn']]]);
assert.deepEqual(suggestGlyphs({ sets: [checkSet('core_slots', indexNames([])), checkSet('liga_basic', indexNames(['fi', 'fl']))] }), [], 'lengkap / manual → tanpa saran');

console.log('Sketch Detector OK — nama glyph, set, tier/flag, artboard kosong & path lolos.');
