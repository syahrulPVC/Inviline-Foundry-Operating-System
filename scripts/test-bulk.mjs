/** Uji isi massal katalog (src/services/bulkService.js). Jalankan: npm run check:bulk */
import assert from 'node:assert/strict';
import storage, { setChangeHook } from '../src/services/storageService.js';
import { applyBulkCopy, applyBulkDetails, BULK_REASON, fillListing, parseMoods, undoBulk } from '../src/services/bulkService.js';
import { emptyListing, listingProgress, readListing } from '../src/services/releaseKitService.js';

const font = (id, extra = {}) => ({ id, tracking_code: `INV-00${id.slice(1)}`, name: `Font ${id}`, category: 'Sans', mood_tags: [], stage_status: 'QC_PASSED', styles: [{ name: 'Regular', format: 'otf' }], channels: [], ...extra });
storage.replaceAll('fonts', [font('f1'), font('f2', { category: 'Script', mood_tags: ['elegant'] }), font('f3', { stage_status: 'NEEDS_FIX' }), font('f4')]);
storage.replaceAll('marketing_kits', [
  { id: 'k1', font_id: 'f1', copy_drafts: [], status: 'DRAFT', tech_facts: { glyph_count: 200, language_support: ['basic_latin'] } },
  { id: 'k2', font_id: 'f2', copy_drafts: [{ id: 'old', fields: { listing_title: 'Lama' } }], status: 'READY', listing: { ...emptyListing(), display_title: 'Judul tim', assets: { c: { cover: 'READY' } } } },
  { id: 'k3', font_id: 'f3', copy_drafts: null, status: 'DRAFT' },
]);
const writes = [];
setChangeHook((entity, changed, removed) => writes.push([entity, changed, removed]));
const f = (id) => storage.get('fonts', id);
const kit = (id) => storage.get('marketing_kits', id);

assert.deepEqual(parseMoods('#Elegan Klasik, bold ,, BOLD'), ['elegan-klasik', 'bold']);

// Kategori & mood: satu tulisan, hanya baris yang berubah, stage tidak tersentuh.
let r = applyBulkDetails(['f1', 'f2', 'f3'], { category: 'script', addMoods: ['elegant'] });
assert.equal(r.changed, 2);
assert.deepEqual(writes, [['fonts', ['f1', 'f3'], []]]);
assert.deepEqual([f('f1').category, f('f1').mood_tags, f('f3').stage_status, f('f4').category], ['Script', ['elegant'], 'NEEDS_FIX', 'Sans']);
applyBulkDetails(['f2'], { addMoods: ['wedding'], removeMoods: ['elegant'] });
assert.deepEqual([f('f2').category, f('f2').mood_tags], ['Script', ['wedding']], 'kategori kosong = tidak diubah');
assert.equal(applyBulkDetails(['f4'], { category: 'Sans' }).changed, 0);

// Urungkan: yang sudah diubah lagi dibiarkan.
storage.update('fonts', 'f3', { mood_tags: ['bold'] });
assert.deepEqual(undoBulk(r.undo), { restored: 1, kept: 1 });
assert.deepEqual([f('f1').category, f('f1').mood_tags, f('f3').category, f('f3').mood_tags], ['Sans', [], 'Script', ['bold']]);

// Draf copy: font yang sudah punya draf dilewati, font tanpa kit dibuatkan.
r = applyBulkCopy(['f1', 'f2', 'f3', 'f4', 'hilang'], { by: 'a@b.c', role: 'admin' });
assert.deepEqual([r.changed, r.skipped, r.listings], [3, 2, 3]);
const [draft] = kit('k1').copy_drafts;
assert.deepEqual([draft.source, draft.reason, draft.created_by], ['fallback', BULK_REASON, 'a@b.c']);
assert.match(draft.fields.listing_title, /^Font f1/);
assert.equal(kit('k1').tech_facts.glyph_count, 200);
assert.equal(kit('k2').copy_drafts.length, 1);
assert.equal(storage.list('marketing_kits', (k) => k.font_id === 'f4').length, 1);
const filled = readListing(kit('k1'));
assert.deepEqual([filled.tagline, filled.pairing, filled.tags.some((x) => x.startsWith('#'))], ['', '', false]);
assert.ok(filled.short_desc.length <= 300 && filled.long_desc.length > filled.short_desc.length);
assert.equal(listingProgress(filled, []).copy.done, 5);
undoBulk(r.undo);
assert.deepEqual([kit('k1').copy_drafts, readListing(kit('k1')).display_title], [[], '']);

// Tanpa lewati: draf baru di depan, tulisan & aset Listing Vault milik tim utuh.
applyBulkCopy(['f2'], { skipExisting: false });
assert.deepEqual([kit('k2').copy_drafts.length, kit('k2').copy_drafts[1].id, kit('k2').status], [2, 'old', 'READY']);
assert.deepEqual([kit('k2').listing.display_title, kit('k2').listing.assets.c.cover, kit('k2').listing.long_desc.length > 0], ['Judul tim', 'READY', true]);
applyBulkCopy(['f1'], { listing: false });
assert.equal(readListing(kit('k1')).long_desc, '');
const full = { ...emptyListing(), display_title: 'a', short_desc: 'b', long_desc: 'c', bullets: ['d'], tags: ['e'] };
assert.equal(fillListing(full, draft.fields, 'x'), null);
console.log('Isi massal OK — kategori, mood, draf copy, listing, dan urungkan lolos.');
