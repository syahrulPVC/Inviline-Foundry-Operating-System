// Uji logika murni Sketch Detector v1: nama glyph, set wajib, tier/flag, artboard kosong, path.
import assert from 'node:assert/strict';
import { SET_DEFS, TIERS, checkSet, classifyFiles, dedupeArtboardFiles, evaluateTier, hasInk, indexNames, parseGlyphName, planUploads, rulesFor, submissionPrefix } from '../src/services/sketchDefs.js';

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

console.log('Sketch Detector OK — nama glyph, set, tier/flag, artboard kosong & path lolos.');
