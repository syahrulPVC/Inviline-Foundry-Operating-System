/** Uji tabel Katalog (src/services/inventoryService.js). Jalankan: npm run check:inventory */
import assert from 'node:assert/strict';
import storage, { setChangeHook } from '../src/services/storageService.js';
import { presetChannels } from '../src/data/channelPresets.js';
import { composeFont, decomposeFont } from '../src/lib/realtimeSchema.js';
import { DB_TABLES } from '../src/lib/realtimeDefs.js';
import { applyLinks, channelOf, cleanUrl, isFilled, linkColumns, linkOf, parseLinks, saveLink, undoBulk } from '../src/services/inventoryService.js';

const font = (id, name, extra = {}) => ({ id, tracking_code: `INV-00${id.slice(1)}`, name, category: 'Sans', mood_tags: [], stage_status: 'QC_PASSED', styles: [], schedule: {}, channels: presetChannels(id), created_at: '2020-01-01T00:00:00Z', ...extra });
storage.replaceAll('fonts', [
  font('f1', 'Cuppy Funny'), font('f2', 'Flux'), font('f3', 'Oat & Ink'), font('f4', 'Cherry Poème'), font('f5', 'Ophelina'),
  font('f6', 'Ophelina Script'), font('f7', 'Kembar'), font('f8', 'kembar'), font('f9', 'Baru', { created_at: '2999-01-01T00:00:00Z' }),
]);
const all = () => storage.list('fonts');
const f = (id) => storage.get('fonts', id);
const cols = linkColumns(all());
const col = (id) => cols.find((c) => c.id === id);
const cm = col('creative_market');
assert.deepEqual(cols.map((c) => c.id), ['creative_market', 'creative_fabrica', 'gumroad', 'envato_elements', 'myfonts', 'inviline_web', 'behance', 'name:1001 fonts', 'asset_url', 'thumbnail_url']);

// Link: dirapikan, yang berbahaya / bukan link ditolak.
assert.equal(cleanUrl(' creativemarket.com/a '), 'https://creativemarket.com/a');
assert.equal(cleanUrl(''), '');
for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'halo', 'https://', 'https://a b.com', `https://a.com/${'x'.repeat(600)}`]) assert.throws(() => cleanUrl(bad), { code: 'LINK_INVALID' }, bad);

// Satu sel: kanal bawaan tidak digandakan, kanal lain dibuat saat pertama diisi, status tidak berubah.
saveLink('f1', cm, 'https://creativemarket.com/x');
assert.equal(f('f1').channels.length, presetChannels().length);
assert.deepEqual([channelOf(f('f1'), cm).url, channelOf(f('f1'), cm).status], ['https://creativemarket.com/x', 'NOT_STARTED']);
const k1001 = col('name:1001 fonts');
saveLink('f1', k1001, 'https://www.1001fonts.com/a');
saveLink('f1', k1001, 'https://www.1001fonts.com/b');
assert.equal(f('f1').channels.filter((c) => c.name === '1001 Fonts').length, 1);
assert.equal(linkOf(f('f1'), k1001), 'https://www.1001fonts.com/b');
saveLink('f1', col('asset_url'), 'https://drive.google.com/d');
assert.ok(isFilled(f('f1'), col('asset_url')) && !isFilled(f('f2'), col('asset_url')));
saveLink('f1', cm, '');
assert.equal(linkOf(f('f1'), cm), '');
assert.ok(linkColumns([{ channels: [{ name: 'Etsy', group: 'MARKETPLACE' }, { name: 'etsy' }] }]).filter((c) => c.id === 'name:etsy').length === 1);

// Field baru utuh setelah dipecah ke tabel database dan disusun lagi.
storage.update('fonts', 'f1', { has_demo: true, thumbnail_url: 'https://a.com/t.png' });
const parts = decomposeFont(f('f1'));
const back = composeFont(parts[DB_TABLES.fonts][0], { channels: parts[DB_TABLES.channels] });
assert.deepEqual([back.has_demo, back.asset_url, back.thumbnail_url, linkOf(back, k1001)], [true, 'https://drive.google.com/d', 'https://a.com/t.png', 'https://www.1001fonts.com/b']);

// Pencocokan font: nama utuh di alamat, nama terpanjang menang, nama di depan & kode INV diutamakan.
const names = (text, picks) => parseLinks(text, cm, all(), picks).map((r) => [r.font?.id ?? null, r.status]);
assert.deepEqual(names([
  'https://cm.com/inviline/123-Cuppy-Funny-Display-Font', 'https://cm.com/influx-font', 'https://cm.com/oat-ink/', 'https://cm.com/cherrypoeme', 'https://cm.com/ophelina-script-font', 'https://cm.com/ophelina',
  'https://cm.com/kembar', 'Flux\thttps://gum.co/l/abc', 'https://cm.com/flux', 'INV-009, https://gum.co/zz', 'cuma teks', '',
].join('\n')), [['f1', 'NEW'], [null, 'NO_FONT'], ['f3', 'NEW'], ['f4', 'NEW'], ['f6', 'NEW'], ['f5', 'NEW'], [null, 'NO_FONT'], ['f2', 'NEW'], ['f2', 'DUPLICATE'], ['f9', 'NEW'], [null, 'BAD_LINK']]);
assert.deepEqual(names('https://gum.co/zz', { 0: 'f7' }), [['f7', 'NEW']]);
assert.deepEqual(names('https://cm.com/%E0%A4%A-flux'), [['f2', 'NEW']]);

// Simpan massal: satu tulisan, hanya baris yang berubah; Tayang menghormati syarat rilis.
const writes = [];
setChangeHook((entity, changed) => writes.push([entity, changed]));
const rows = parseLinks('https://cm.com/flux\nINV-009 https://cm.com/baru\nhttps://cm.com/tidak-ada', cm, all());
let r = applyLinks(cm, rows, { live: true });
assert.deepEqual([r.changed, r.held, writes], [2, 1, [['fonts', ['f2', 'f9']]]]);
assert.deepEqual(['f2', 'f9'].map((id) => { const c = channelOf(f(id), cm); return [c.url, c.status, c.live_date]; }), [['https://cm.com/flux', 'LIVE', null], ['https://cm.com/baru', 'NOT_STARTED', null]]);
assert.deepEqual(parseLinks('https://cm.com/flux\nINV-009 https://cm.com/lain', cm, all()).map((x) => x.status), ['SAME', 'REPLACE']);
assert.equal(applyLinks(cm, parseLinks('https://cm.com/flux', cm, all())).changed, 0);
assert.deepEqual(undoBulk(r.undo), { restored: 2, kept: 0 });
assert.deepEqual([linkOf(f('f2'), cm), channelOf(f('f2'), cm).status], ['', 'NOT_STARTED']);
r = applyLinks(k1001, parseLinks('https://1001.com/flux', k1001, all()));
assert.equal(linkOf(f('f2'), k1001), 'https://1001.com/flux');
// CSV: tiga kolom baru ikut diekspor dan bisa diimpor; file lama tanpa kolom itu tidak menghapus isinya.
const { applyCsvImport, datasetColumns, datasetRows, planCsvImport } = await import('../src/services/csvService.js');
const row = datasetRows('fonts').find((x) => x.font_id === 'f1');
assert.deepEqual([row.has_demo, row.asset_url, row.thumbnail_url], [true, 'https://drive.google.com/d', 'https://a.com/t.png']);
assert.ok(['has_demo', 'asset_url', 'thumbnail_url'].every((k) => datasetColumns('fonts').some((c) => c.key === k)));
const opts = { dataset: 'fonts', role: 'admin' };
applyCsvImport('tracking_code,name,designer\nINV-001,Cuppy Funny,Uji\n', opts);
assert.deepEqual([f('f1').designer, f('f1').has_demo, f('f1').asset_url], ['Uji', true, 'https://drive.google.com/d']);
applyCsvImport('tracking_code,name,has_demo,asset_url\nINV-002,Flux,ya,https://drive.google.com/z\n', opts);
assert.deepEqual([f('f2').has_demo, f('f2').asset_url], [true, 'https://drive.google.com/z']);
assert.ok(JSON.stringify(planCsvImport('tracking_code,name,asset_url\nINV-002,Flux,javascript:x\n', opts)).includes('INVALID_URL'));
console.log('Tabel Katalog OK — link, pencocokan font, simpan massal, urungkan, dan sinkronisasi lolos.');
