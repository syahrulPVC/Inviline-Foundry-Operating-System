// Uji logika murni Sketch Detector v1: nama glyph, set wajib, tier/flag, artboard kosong, path.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import opentype from 'opentype.js';
import { confusedEth, extraMissing, reportSets, shapeOf, SUFFIX_EXAMPLES } from '../src/services/glyphGuide.js';
import { assign, buildReference, readAlternates, readLigatures, readOrdered, quoteOf, SYMBOL_CHARS } from '../src/services/glyphReader.js';
import { alignedCells, countCells, eraseGrid, fillCells, findCells, isBorder, isDecor, isFrame, joinPieces, matchCaptions, sheetMask, splitTexts, splitTouching } from '../src/services/sheetLayout.js';
import { SET_DEFS, TIERS, checkSet, classifyFiles, dedupeArtboardFiles, evaluateTier, findShapes, hasInk, indexNames, mergeShapes, parseGlyphName, planUploads, readSheet, rulesFor, sheetHeads, submissionPrefix } from '../src/services/sketchDefs.js';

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

// Template berkotak: panel putih di atas artboard transparan, header merah, grid tipis menimpa glyph.
{
  const [W, H] = [400, 120];
  const img = new Uint8ClampedArray(W * H * 4);
  const fill = (x, y, w, h, c) => { for (let j = y; j < y + h; j += 1) for (let i = x; i < x + w; i += 1) img.set([...c, 255], (j * W + i) * 4); };
  fill(0, 0, W, 15, [204, 0, 0]);
  fill(20, 10, 370, 100, [255, 255, 255]);
  for (const y of [40, 80]) fill(30, y, 301, 1, [0, 0, 0]);
  for (let x = 30; x <= 330; x += 30) fill(x, 40, 1, 41, [0, 0, 0]);
  fill(36, 50, 18, 20, [0, 0, 0]);
  fill(84, 50, 18, 20, [0, 0, 0]); // menimpa garis tegak
  const plain = findShapes(img, W, H);
  assert.ok(plain.length <= 2, 'tanpa pembersihan: panel, grid & glyph menyatu');
  const clean = findShapes(img, W, H, eraseGrid(sheetMask(img, W, H), W, H)).filter((s) => s.y0 >= 20);
  assert.deepEqual(clean.map((b) => [b.x0, b.y0, b.x1, b.y1, b.area]), [[36, 50, 54, 70, 360], [84, 50, 102, 70, 360]]);
}
// Teks: karakter tunggal berjarak lebar = caption kotak, bukan judul bagian.
const captionText = [...'ABCDE'].map((text, i) => ({ text, x: 30 + i * 80, y: 230, size: 8 }));
const texts = splitTexts([{ text: 'Standard ', x: 100, y: 50, size: 20 }, { text: 'Glyphs', x: 180, y: 50, size: 20 }, ...captionText]);
assert.deepEqual([texts.labels, texts.captions.map((c) => c.items.map((i) => i.char).join(''))], [[{ text: 'Standard Glyphs', y: 50 }], ['ABCDE']]);
assert.deepEqual(splitTexts([{ text: '700', x: 900, y: 51, size: 11 }, { text: 'Caps Height', x: 800, y: 51, size: 9 }, { text: 'INTERNATIONAL GLYPHS', x: 100, y: 50, size: 100 }]).labels.map((l) => l.text), ['700Caps Height', 'INTERNATIONAL GLYPHS'], 'label garis bantu yang segaris tidak menelan judul');
assert.equal(splitTexts([...'JUDUL'].map((text, i) => ({ text, x: i * 9, y: 0, size: 10 }))).labels[0].text, 'JUDUL', 'huruf rapat tetap judul');
// Label SVG dari Illustrator: kata dipecah pada tiap kerning, potongan pertama tanpa tspan.
const piece = (text, x) => ({ text, x, y: 0, size: 133 });
const word = (...list) => joinPieces(list.map(([text, x]) => piece(text, x))).map((p) => p.text);
assert.deepEqual(word(['UPPE', 0], ['R', 293], ['C', 365], ['ASE', 442]), ['UPPERCASE']);
assert.deepEqual(word(['A', 0], ['L', 81], ['TERN', 132], ['A', 423], ['TES G', 494], ['L', 805], ['Y', 857], ['PHS', 928]), ['ALTERNATES GLYPHS']);
assert.deepEqual(word(['UP', 0], ['PER', null], ['CASE', 260]), ['UPPERCASE'], 'tspan tanpa x menyambung');
assert.deepEqual(word(['A', 0], ['B', 400], ['C', 800]), ['A', 'B', 'C'], 'caption berjauhan tetap terpisah');
const [rowA, rowB] = [line(3, 100), line(3, 300)];
assert.deepEqual([...matchCaptions([rowA, rowB], texts.captions, 100).keys()], [rowA], 'satu caption satu baris: yang terdekat');
// Glyph yang menempel dipisah menurut path vektornya; path bertumpuk tidak.
const solid = (x0, y0, w, h) => ({ ...box(x0, y0, w, h), runs: Array.from({ length: h }, (_, i) => ({ x0, x1: x0 + w, y0: y0 + i, y1: y0 + i + 1, area: w })) });
const [pa, pb] = [solid(0, 0, 80, 100), solid(80, 0, 70, 100)];
assert.deepEqual(splitTouching(mergeShapes(pa, pb), [pa, pb], 100, mergeShapes).map((g) => [g.x0, g.x1]), [[0, 80], [80, 150]]);
const bar = solid(20, 100, 60, 20);
assert.equal(splitTouching(mergeShapes(solid(0, 0, 130, 100), bar), [solid(0, 0, 130, 100), bar], 100, mergeShapes).length, 1);
const ring = { ...box(0, 0, 50, 90), area: 270, runs: Array.from({ length: 90 }, (_, y) => (y === 0 || y === 89 ? [{ x0: 0, x1: 50, y0: y }] : [{ x0: 0, x1: 1, y0: y }, { x0: 49, x1: 50, y0: y }])).flat() };
assert.equal(isFrame(ring), true);
assert.equal(isFrame(solid(0, 0, 50, 90)), false);
// Glyph dihapus: urutan + bentuk menentukan mana yang hilang, termasuk bila sisanya bergeser dari kotaknya.
const ref = buildReference([{ h: 40, baseline: 40, glyphs: new Map(Object.entries(SHAPES).map(([c, r]) => [c, draw(r)])) }]);
const kept = [draw(SHAPES.H), draw(SHAPES.T, 100)].map((glyph) => ({ glyph, baseline: 40 }));
assert.deepEqual(readOrdered(kept, 40, [...'HLT'].map((char, i) => ({ char, x: 20 + i * 100 })), ref).map((x) => x.name), ['H', 'T'], 'T di kotak L tetap T');
const missingOrder = { order: (glyphs) => glyphs.map((_, i) => ({ name: 'ABDE'[i] })) };
const gone = readSheet([...line(4, 100), ...line(26, 400)], { width: 2100, height: 700, labels: [{ text: 'Standard Glyphs', y: 50 }, { text: 'LOWERCASE', y: 380 }], captions: texts.captions, reader: missingOrder });
assert.deepEqual(gone.sections[0], { label: 'Standard Glyphs (A–E)', count: 4, read: ['A', 'B', 'D', 'E'], missing: ['C'] });
assert.equal(gone.sections[1].count, 26);
assert.equal(confusedEth({ sets: [{ missing: ['ð'] }], sections: [{ read: ['đ'] }] }), true);
assert.equal(confusedEth({ sets: [{ missing: ['ð'] }], sections: [{}] }), false);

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
assert.deepEqual(reportSets(r).slice(0, 1).map((s) => [s.id, s.blocking, s.guide.map((g) => g.name)]), [['latin1_supplement', true, ['Thorn', 'germandbls', 'thorn']]]);
assert.deepEqual(reportSets({ sets: [checkSet('core_slots', indexNames([])), checkSet('liga_basic', indexNames(['fi', 'fl']))] }).map((s) => [s.open, s.guide]), [[false, []], [false, []]], 'lengkap / manual → tanpa saran');
// Huruf biasa cukup didaftar (A–Z, a–z, 0–9 terpisah), tanpa kartu bentuk.
const partial = checkSet('ascii_core', indexNames(SET_DEFS.ascii_core.chars.filter((c) => !'YZz89'.includes(c))));
// Set MyFonts: wajib tetapi tidak menahan tier; karakter yang juga kurang di Latin-1 hanya diberi acuan sekali.
const noOslash = [...LATIN1].filter((c) => c !== 'ø');
const my = evaluateTier({ count: 320, names: [...LATIN1], rules: [rule('lite', 160, 'ascii_core'), rule('standard', 300, 'latin1_supplement', 'myfonts_minimum')], targetTier: 'standard' });
assert.deepEqual([my.detected_tier, my.flags, my.sets.find((s) => s.id === 'myfonts_minimum').status], ['standard', [], 'PARTIAL']);
const twice = reportSets({ sets: ['latin1_supplement', 'myfonts_minimum'].map((id) => checkSet(id, indexNames(noOslash))) });
assert.deepEqual(twice.map((s) => [s.groups.flat().includes('ø'), s.guide.some((g) => g.ch === 'ø')]), [[true, true], [true, false]]);

const [asciiRow] = reportSets({ sets: [partial] });
assert.deepEqual([asciiRow.groups.map((g) => g.join('')), asciiRow.guide], [['YZ', 'z', '89'], []]);
assert.deepEqual(extraMissing({ sets: [partial], sections: [{ missing: ['Z', '×'] }, {}] }), ['×']);
assert.deepEqual(extraMissing({ sets: [partial] }), [], 'laporan lama tanpa sections');
// Kurang berapa glyph untuk tier berikutnya; tidak dobel bila tertahan set.
assert.deepEqual(ev(299, [...LATIN1]).next, { tier: 'standard', short: 1, sets: [] });
assert.deepEqual(ev(299, []).next.sets, ['latin1_supplement']);
assert.deepEqual([ev(600, []).next, ev(10, []).next], [null, null]);

// Kutip: batang lurus (boleh miring) vs berkepala bulat di atas / bawah.
const stroke = (at, width, x = 0) => Array.from({ length: 30 }, (_, y) => ({ y0: y, x0: Math.round(x + at(y)), x1: Math.round(x + at(y) + width(y)) }));
const comma = [(y) => (y < 14 ? 0 : 10 - (y - 14) * 0.6), (y) => (y < 14 ? 18 : Math.max(5, 9 - (y - 14) * 0.3))];
const turned = comma.map((f, k) => (k ? (y) => f(29 - y) : (y) => 18 - f(29 - y) - comma[1](29 - y)));
const mark = (...strokes) => quoteOf({ runs: strokes.flat(), parts: strokes.length });
const lean = (k) => [(y) => 20 + k * y, () => 14];
assert.deepEqual([mark(stroke(...lean(0.25))), mark(stroke(...lean(-0.25))), mark(stroke(...lean(-0.25)), stroke(...lean(-0.25), 24))], ['`', "'", '"'], 'kutip lurus yang miring');
assert.deepEqual([mark(stroke(...turned)), mark(stroke(...comma)), mark(stroke(...turned), stroke(...turned, 24)), mark(stroke(...comma), stroke(...comma, 24))], ['‘', '’', '“', '”'], 'kutip lengkung');

// Template berkotak: hanya kotak berisi yang dihitung, kotak kosong dilaporkan per bagian.
{
  const [W, H] = [1000, 400];
  const box = (m, x0, y0, x1, y1) => { for (let y = y0; y < y1; y += 1) m.fill(1, y * W + x0, y * W + x1); };
  const template = (runs, ink) => {
    const m = new Uint8Array(W * H);
    for (const [x0, n] of runs) {
      box(m, x0, 50, x0 + n * 50 + 1, 51);
      box(m, x0, 110, x0 + n * 50 + 1, 111);
      for (let i = 0; i <= n; i += 1) box(m, x0 + i * 50, 50, x0 + i * 50 + 1, 111);
    }
    for (const b of ink) box(m, ...b);
    const spaces = findShapes(null, W, H, m.map((v) => 1 - v));
    const found = findCells(spaces, W, H);
    const drawn = findShapes(null, W, H, eraseGrid(m, W, H)).filter((s) => !isBorder(s, spaces));
    return { found, drawn, cells: alignedCells(found, drawn) };
  };
  const runs = [[100, 5], [400, 4]]; // Ligature, celah selebar satu kotak, Alternate
  const texts = [{ text: 'Ligature', x: 125, y: 40, size: 10 }, { text: 'Alternate', x: 425, y: 40, size: 10 }, { text: 'ﬀ', x: 125, y: 120, size: 6 }, { text: 'ﬁ', x: 175, y: 120, size: 6 }];
  const heads = sheetHeads(splitTexts(texts).labels);
  assert.deepEqual(heads.map((l) => l.text), ['Ligature', 'Alternate'], 'judul sebaris dipisah');
  // Dua coretan dalam satu kotak (½, №) = satu glyph.
  const a = template(runs, [[110, 70, 118, 100], [130, 70, 138, 100], [415, 70, 435, 100]]);
  assert.equal(a.cells.length, 9, 'celah antar deretan bukan kotak');
  const filled = fillCells(a.cells, a.drawn, a.drawn, texts, mergeShapes);
  assert.equal(filled.shapes.length, 2);
  assert.deepEqual(countCells(a.cells, heads, texts), { total: 9, empty: 7, sections: [{ label: 'Ligature', total: 5, empty: 4, names: ['fi'] }, { label: 'Alternate', total: 4, empty: 3, names: [] }] });
  const sheet = readSheet(filled.shapes, { width: W, height: H, labels: splitTexts(texts).labels });
  assert.deepEqual(sheet.names, ['f_f', ''], 'nama dari label kotak');
  assert.equal(template(runs, []).drawn.length, 0, 'template kosong = 0 glyph');
  // Kepala halaman dan label yang bukan teks di bawah kotak bukan glyph.
  const extra = template(runs, [[0, 180, 900, 390], [120, 116, 128, 122], [600, 70, 620, 100]]);
  assert.deepEqual(extra.drawn.filter((s) => !isDecor(s, extra.cells)).map((s) => s.x0), [600]);
  // Glyph yang tidak mengikuti kotak: deretannya tidak dipakai.
  const loose = template([[100, 5]], [[110, 70, 170, 100], [180, 70, 240, 100]]);
  assert.deepEqual([loose.found.length, loose.cells.length], [5, 0]);
  // Teks ketikan yang tampak dihitung dengan namanya; teks di layer tersembunyi tidak.
  for (const hidden of [false, true]) {
    const t = template([[100, 5]], [[215, 70, 235, 100]]);
    const r = fillCells(t.cells, [], t.drawn, [{ text: 'ß', x: 225, y: 100, size: 30, hidden }], mergeShapes);
    assert.deepEqual([r.typed, r.shapes[0]?.char], hidden ? [0, undefined] : [1, 'ß']);
  }
}

// Bentuk acuan simbol dibawa aplikasi sendiri; tanpa ini hasil bergantung pada font sistem.
const symbols = opentype.parse(new Uint8Array(readFileSync(new URL('../src/assets/glyph-reference/symbols.woff', import.meta.url))).buffer);
assert.deepEqual(SYMBOL_CHARS.filter((c) => !symbols.charToGlyphIndex(c)), [], 'font simbol acuan harus lengkap');

console.log('Sketch Detector OK — nama glyph, set, tier/flag, artboard kosong & path lolos.');
