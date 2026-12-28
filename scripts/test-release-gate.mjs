/** Uji gerbang rilis, tier font & harga (src/services/releaseGate.js). Jalankan: npm run check:gate */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mem = new Map();
globalThis.window = { localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) }, addEventListener() {} };
const { default: storage } = await import('../src/services/storageService.js');
const G = await import('../src/services/releaseGate.js');
const { applyServerRole, getSession } = await import('../src/services/authService.js');
const { CHECKLIST_ITEMS } = await import('../src/services/releaseKitService.js');
const { SET_DEFS, fontSets } = await import('../src/services/sketchDefs.js');

const rule = (tier, min_glyphs, required_sets) => ({ id: tier, category: 'sans_serif', tier, min_glyphs, required_sets, recommended_sets: [] });
const rules = [rule('lite', 180, ['ascii_core', 'punct_core']), rule('standard', 350, ['ascii_core', 'latin1_supplement', 'myfonts_minimum']), rule('pro', 600, ['latin_extended']), rule('extended', 900, ['currency_extended'])];
storage.setPref(G.RULES_PREF, rules);

const allSets = Object.fromEntries(Object.keys(SET_DEFS).map((k) => [k, 'OK']));
const report = (glyph_count, tier_sets = allSets) => ({ metadata: { glyph_count }, coverage: { status: 'PASS', groups: [] }, tier_sets });
const channel = { id: 'c1', name: 'MyFonts', group: 'MARKETPLACE', status: 'NOT_STARTED' };
const done = Object.fromEntries(CHECKLIST_ITEMS.map((k) => [k, { done: true }]));
const listing = { display_title: 'a', tagline: 'b', short_desc: 'c', long_desc: 'd', pairing: 'e', bullets: ['1', '2', '3'], tags: ['1', '2', '3', '4', '5'], assets: { c1: { cover: 'READY', specimen: 'READY', metadata: 'READY' } } };
const setup = (count, patch = {}, sets) => {
  for (const e of ['fonts', 'font_releases_and_xray', 'marketing_kits', 'handover_notes']) storage.replaceAll(e, []);
  storage.create('font_releases_and_xray', { id: 'r1', font_id: 'f1', style_id: 's1', xray_report: report(count, sets) });
  storage.create('marketing_kits', { id: 'k1', font_id: 'f1', listing });
  return storage.create('fonts', { id: 'f1', tracking_code: 'INV-900', name: 'Uji', category: 'Sans', mood_tags: [], current_version: '1.0', created_at: '2027-01-05T00:00:00Z', styles: [{ id: 's1', name: 'Regular', xray_status: 'PASS', latest_release_id: 'r1' }], channels: [channel], release_checklist: { items: done }, ...patch });
};
const live = { ...channel, status: 'LIVE' };
const blocked = (font, prev, next) => { try { G.assertChannelRelease(font, prev, next); return null; } catch (e) { assert.equal(e.code, 'RELEASE_BLOCKED'); return e.params.items; } };

// Lengkap → lolos; harga mengikuti tier.
let f = setup(360);
assert.equal(blocked(f, channel, live), null);
assert.deepEqual([G.releaseGate(f).tier.tier, G.releaseGate(f).price.prices.desktop], ['standard', 30]);
assert.equal(G.releaseGate(setup(950)).price.prices.desktop, 49);

// Tier turun bila glyph atau set wajib kurang, dan Lite tidak boleh LIVE dengan minimum Standard.
f = setup(349);
assert.deepEqual([G.releaseGate(f).tier.tier, G.releaseGate(f).tier.next.short, blocked(f, channel, live)], ['lite', 1, ['tier']]);
f = setup(400, {}, { ...allSets, myfonts_minimum: 'PARTIAL' });
assert.deepEqual(G.releaseGate(f).tier.next.missing, ['myfonts_minimum']);
assert.equal(G.releaseGate(setup(100)).tier.reason, 'BELOW_LITE');
assert.equal(G.releaseGate(setup(400, { category: 'Buatan Sendiri' })).tier.reason, 'NO_CATEGORY');
// Laporan X-Ray lama: set yang tidak terbukti tidak dianggap ada.
f = setup(400, {}, null);
assert.deepEqual([G.releaseGate(f).tier.tier, G.releaseGate(f).tier.next.unknown], ['lite', ['latin1_supplement', 'myfonts_minimum']]);

// Terjadwal ikut dikunci; kanal showcase, status lain & kanal yang sudah LIVE tidak ditahan.
f = setup(200);
assert.ok(blocked(f, channel, { ...channel, status: 'SCHEDULED' }));
assert.equal(blocked(f, channel, { ...channel, status: 'IN_PROGRESS' }), null);
assert.equal(blocked(f, { ...channel, group: 'SHOWCASE' }, { ...live, group: 'SHOWCASE' }), null);
assert.equal(blocked(f, live, { ...live, url: 'https://x' }), null);
assert.ok(blocked(f, { ...live, status: 'PAUSED' }, live));

// Tiap syarat menahan sendiri.
f = setup(360, { styles: [{ id: 's1', xray_status: 'FAIL', latest_release_id: 'r1' }] });
assert.deepEqual(blocked(f, channel, live), ['qc']);
f = setup(360, { release_checklist: { items: {} } });
assert.deepEqual(blocked(f, channel, live), ['bundle']);
f = setup(360);
assert.deepEqual(blocked(f, channel, { ...live, id: 'c2' }), ['listing']);
f = setup(360, { mood_tags: ['retro', 'bold', 'poster'], description: 'groovy vintage headline' });
storage.create('fonts', { ...f, id: 'f2', name: 'Kembar' });
assert.deepEqual(blocked(f, channel, live), ['cannibal']);
const { REVIEW_STATUS } = await import('../src/services/insightDefs.js');
storage.setPref('cannibal_reviews', { f1__f2: { status: REVIEW_STATUS.find((s) => !['OPEN', 'WATCH'].includes(s)) } });
assert.equal(blocked(f, channel, live), null);

// Font lama: tidak ditahan, harga Standard.
f = setup(200, { created_at: '2026-08-01T00:00:00Z' });
assert.equal(blocked(f, channel, live), null);
assert.equal(G.releaseGate(f).price.prices.desktop, 30);

// Tanpa hak Lead/Admin tidak ada yang bisa diubah.
const as = (role, foundryRole) => applyServerRole(getSession(), { role, foundryRole });
assert.throws(() => G.savePolicy(G.DEFAULT_POLICY), { code: 'RELEASE_POLICY_DENIED' });
as('font_designer', 'font_designer');
assert.throws(() => G.saveFontPrices('f1', null), { code: 'RELEASE_POLICY_DENIED' });
assert.throws(() => G.allowRelease('f1', 'alasan panjang', ''), { code: 'RELEASE_POLICY_DENIED' });

// Lead mengubah harga, syarat, harga khusus, dan izin rilis.
as('team', 'creative_director');
const p = structuredClone(G.readPolicy());
p.prices.standard.desktop = 35;
p.checks.bundle = false;
G.savePolicy(p);
f = setup(360, { release_checklist: { items: {} } });
assert.equal(blocked(f, channel, live), null);
assert.equal(G.releaseGate(f).price.prices.desktop, 35);
assert.throws(() => G.savePolicy({ ...p, prices: { ...p.prices, pro: { ...p.prices.pro, web: 0 } } }), { code: 'PRICE_INVALID' });
f = G.saveFontPrices('f1', { desktop: 60, web: 35, bundle: 80, family: 120 });
assert.deepEqual([G.releaseGate(f).price.prices.desktop, G.releaseGate(f).price.custom.includes('web')], [60, true]);
assert.deepEqual(Object.keys(f.pricing).sort(), ['at', 'bundle', 'by', 'desktop', 'family', 'web']);
f = G.saveFontPrices('f1', { desktop: 35, web: 30, bundle: 50, family: 75 });
assert.deepEqual(G.releaseGate(f).price.custom, ['bundle']);
assert.equal(f.pricing.desktop, undefined, 'harga yang sama dengan tier tetap mengikuti tier');
f = G.saveFontPrices('f1', null);
assert.equal(G.releaseGate(f).price.prices.desktop, 35);

f = setup(200);
assert.throws(() => G.allowRelease('f1', 'ok', ''), { code: 'OVERRIDE_REASON' });
G.allowRelease('f1', 'Pesanan klien mendesak', 'izin');
f = storage.get('fonts', 'f1');
assert.equal(blocked(f, channel, live), null);
assert.equal(storage.list('handover_notes').length, 1);
assert.ok(blocked({ ...f, current_version: '2.0' }, channel, live), 'izin gugur di versi baru');
G.revokeRelease('f1', 'cabut');
assert.ok(blocked(storage.get('fonts', 'f1'), channel, live));

// Ringkasan dashboard sama dengan penilaian per font.
f = setup(200);
storage.create('fonts', { ...f, id: 'f2', name: 'Lama', category: 'Script', created_at: '2026-01-01T00:00:00Z' });
let o = G.releaseOverview();
assert.deepEqual(o.groups, { open: 0, held: 1, allowed: 0, legacy: 1 });
assert.deepEqual([o.held[0].font.id, o.held[0].failed, o.tiers.lite, o.unrated], ['f1', ['tier'], 1, 1]);
setup(360, {}, null);
o = G.releaseOverview();
assert.deepEqual([o.unrated, o.tiers.lite, 'bundle' in o.missing], [1, 0, false]);
// Katalog besar tetap cepat dihitung.
const many = Array.from({ length: 300 }, (_, i) => ({ ...f, id: `m${i}`, name: `M${i}` }));
const t0 = performance.now();
G.releaseOverview({ fonts: many });
console.log(`  300 font dinilai dalam ${Math.round(performance.now() - t0)} ms`);

// Data rusak → bawaan, gerbang tetap tertutup.
assert.deepEqual(G.normalizePolicy({ checks: 'x', prices: { lite: { desktop: 'abc' } } }).prices, G.DEFAULT_POLICY.prices);
assert.ok(Object.values(G.normalizePolicy([]).checks).every(Boolean));

// Set dari font jadi: karakter, ligatur (nama/fitur), dan alternatif dari fitur OpenType.
const s = fontSets({ chars: [...SET_DEFS.latin1_supplement.chars], names: ['f_i', 'fl', 'A.alt1'], tags: ['ss01'] });
assert.deepEqual([s.latin1_supplement, s.liga_basic, s.calt_or_ss, s.swash_sets], ['OK', 'OK', 'OK', 'MISSING']);
assert.notEqual(s.latin_extended, 'OK');

// Semua jalur yang mengubah status kanal melewati gerbang.
for (const file of ['catalogService', 'csvService']) assert.match(readFileSync(new URL(`../src/services/${file}.js`, import.meta.url), 'utf8'), /assertChannelRelease\(font, /);
console.log('Gerbang rilis OK — tier, harga, syarat, hak akses, dan izin rilis lolos.');
