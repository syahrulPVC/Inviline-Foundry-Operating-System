/** Uji standar glyph demo (src/services/demoStandard.js). Jalankan: npm run check:demo */
import assert from 'node:assert/strict';
import { checkDemo, defaultDemo, demoChars, demoSize, readDemo, withheldLabel, withheldSets } from '../src/services/demoStandard.js';
import { TIERS } from '../src/services/sketchDefs.js';
import { guidelineRule } from '../src/services/releaseGate.js';

// Minimum glyph terkecil per jenis di database (Lite) — demo selalu lebih kecil & naik per tier.
const LITE_MIN = { sans_serif: 180, serif: 180, slab_serif: 180, script: 160, handwritten: 160, brush: 160, monospace: 160, display: 120, decorative: 120, blackletter: 120, grunge: 120, icon: 40 };
const table = {};
for (const [category, min] of Object.entries(LITE_MIN)) {
  const demos = TIERS.map((tier) => defaultDemo({ category, tier }));
  table[category] = demos.map((d) => d.glyphs).join(' / ');
  demos.forEach((d, i) => {
    checkDemo(d, i ? 1000 : min);
    assert.ok(!i || d.glyphs > demos[i - 1].glyphs, `${category}: demo naik per tier`);
  });
}
assert.deepEqual([table.sans_serif, table.display, table.script, table.monospace, table.icon], ['69 / 77 / 82 / 88', '59 / 69 / 77 / 82', '59 / 69 / 79 / 80', '77 / 83 / 84 / 89', '10 / 20 / 30 / 40']);

const rule = { category: 'script', tier: 'standard', min_glyphs: 300, required_sets: ['ascii_core', 'punct_core', 'latin1_supplement'], recommended_sets: ['ss01'], preview_spec: { markets: [] }, is_default_target: true };
const demo = readDemo(rule);
assert.deepEqual(demo, defaultDemo(rule));
assert.deepEqual(withheldSets(rule, demo), ['punct_core', 'latin1_supplement', 'ss01']);
const lite = defaultDemo({ category: 'script', tier: 'lite' });
assert.deepEqual(withheldSets({ ...rule, required_sets: ['ascii_core'], recommended_sets: [] }, lite), ['digits_core']);
assert.equal(withheldLabel('digits_core', lite), '0–9');
assert.equal(withheldLabel('punct_core', lite), 'Punctuation core: : ; " ( ) / @ #');
assert.equal(demoChars(['punct_basic', 'punct_core']).length, 15, 'karakter yang sama tidak dihitung dua kali');
assert.equal(demoSize(['liga_basic', 'ss01']), 3);
assert.deepEqual(readDemo({ ...rule, preview_spec: { demo: { glyphs: 75, sets: ['letters_core'] } } }), { glyphs: 75, sets: ['letters_core'] });
assert.deepEqual(readDemo({ ...rule, preview_spec: { demo: { glyphs: 0, sets: 'x' } } }), demo);
for (const bad of [{ glyphs: 300, sets: ['letters_core'] }, { glyphs: 51, sets: ['letters_core'] }, { glyphs: 60, sets: [] }, { glyphs: NaN, sets: ['core_slots'] }]) assert.throws(() => checkDemo(bad, 300), { code: 'DEMO_RANGE' });

const rules = [{ ...rule, category: 'sans_serif' }, { ...rule, category: 'sans_serif', tier: 'pro', is_default_target: false }];
assert.equal(guidelineRule({ category: 'Sans' }, 'pro', rules).tier, 'pro');
assert.equal(guidelineRule({ category: 'Sans' }, null, rules).tier, 'standard');
assert.equal(guidelineRule({ category: 'Pixel' }, 'pro', rules), null);
console.log('Standar glyph demo OK —', JSON.stringify(table));
