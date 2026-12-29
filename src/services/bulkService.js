/**
 * bulkService — ubah banyak font sekaligus dari katalog: kategori, mood tag, dan draf copy.
 *
 * Tiap aksi ditulis SEKALI lewat storage.replaceAll dan hanya baris yang benar-benar berubah yang
 * diganti, jadi hanya baris itu yang dikirim ke database. Tiap aksi mengembalikan `undo`
 * ({ entity, rows: [{ id, before, after }] }[]) untuk undoBulk.
 */
import { normalizeCategory } from '../data/categories.js';
import { buildCopyContext, buildDraftEntry, generateFallbackCopy, MAX_DRAFTS } from './copyGenerator.js';
import { LISTING_LIMITS, readListing, TAG_LIMIT } from './releaseKitService.js';
import storage, { newId } from './storageService.js';

/** Alasan draf tanpa Claude (`marketing.ai_reason.BULK`). */
export const BULK_REASON = 'BULK';

/** "#Elegan Klasik, bold" → ['elegan-klasik', 'bold'] — bentuk yang sama dengan Inspector. */
export function parseMoods(text) {
  const all = String(text ?? '').split(',').map((x) => x.trim().toLowerCase().replace(/^#/, '').trim().replace(/\s+/g, '-'));
  return [...new Set(all.filter(Boolean))];
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pick = (row, patch) => Object.fromEntries(Object.keys(patch).map((k) => [k, row[k] ?? null]));

/** `patchOf(row)` → field yang berubah, atau null bila baris dibiarkan. */
export function writeMany(entity, patchOf) {
  const at = new Date().toISOString();
  const rows = [];
  const next = storage.list(entity).map((row) => {
    const patch = patchOf(row);
    if (!patch) return row;
    rows.push({ id: row.id, before: pick(row, patch), after: patch });
    return { ...row, ...patch, updated_at: at };
  });
  if (rows.length) storage.replaceAll(entity, next);
  return { entity, rows };
}

/** Kategori kosong = tidak diubah. Mood ditambah / dilepas tanpa menghapus mood lain. */
export function applyBulkDetails(ids, { category = null, addMoods = [], removeMoods = [] }) {
  const chosen = new Set(ids);
  const cat = normalizeCategory(category);
  const done = writeMany('fonts', (f) => {
    if (!chosen.has(f.id)) return null;
    const moods = f.mood_tags ?? [];
    const next = [...new Set([...moods.filter((m) => !removeMoods.includes(m)), ...addMoods])];
    const patch = { ...(cat && cat !== f.category && { category: cat }), ...(!same(moods, next) && { mood_tags: next }) };
    return Object.keys(patch).length ? patch : null;
  });
  return { changed: done.rows.length, undo: [done] };
}

/** Isi bagian Listing Vault yang masih kosong dari draf copy; tulisan tim tidak ditimpa. Null bila tidak ada yang diisi. */
export function fillListing(listing, copy, at) {
  const intro = copy.description.split('\n')[0];
  const cut = intro.length > LISTING_LIMITS.short_desc ? intro.slice(0, LISTING_LIMITS.short_desc).replace(/\s+\S*$/, '') : intro;
  const out = { ...listing };
  for (const [k, v] of [['display_title', copy.listing_title], ['short_desc', cut], ['long_desc', copy.description]]) if (!String(out[k] ?? '').trim()) out[k] = v;
  if (!out.bullets.length) out.bullets = copy.included;
  if (!out.tags.length) out.tags = copy.hashtags.map((h) => h.replace(/^#/, '')).slice(0, TAG_LIMIT);
  return same(out, listing) ? null : { ...out, updated_at: at };
}

const draftsOf = (kit) => (Array.isArray(kit?.copy_drafts) ? kit.copy_drafts.filter((d) => d?.fields) : []);
export const hasCopy = (kit) => draftsOf(kit).length > 0;

/**
 * Draf copy untuk banyak font dari data katalog & X-Ray, tanpa memanggil API berbayar.
 * `skipExisting`: font yang sudah punya draf dilewati. `listing`: isi juga Listing Vault yang kosong.
 */
export function applyBulkCopy(ids, { skipExisting = true, listing = true, by = null, role = null } = {}) {
  const at = new Date().toISOString();
  const fonts = new Map(storage.list('fonts').map((f) => [f.id, f]));
  const kitOf = new Map(storage.list('marketing_kits').map((k) => [k.font_id, k]));
  const chosen = new Set(ids.filter((id) => fonts.has(id) && !(skipExisting && hasCopy(kitOf.get(id)))));
  // Kit biasanya sudah dibuat oleh X-Ray; font tanpa kit dibuatkan dulu.
  for (const id of chosen) if (!kitOf.has(id)) kitOf.set(id, storage.create('marketing_kits', { font_id: id, release_id: null, tech_facts: null, copy_drafts: [], status: 'DRAFT' }));
  const targets = new Set([...chosen].map((id) => kitOf.get(id).id));
  let listings = 0;
  const done = writeMany('marketing_kits', (kit) => {
    if (!targets.has(kit.id)) return null;
    const copy = generateFallbackCopy(buildCopyContext(fonts.get(kit.font_id), kit));
    const entry = buildDraftEntry({ id: newId('copy'), copy, source: 'fallback', reason: BULK_REASON, by, role, at });
    const filled = listing ? fillListing(readListing(kit), entry.fields, at) : null;
    if (filled) listings += 1;
    return { copy_drafts: [entry, ...draftsOf(kit)].slice(0, MAX_DRAFTS), ...(filled && { listing: filled }) };
  });
  return { changed: done.rows.length, skipped: ids.length - done.rows.length, listings, undo: [done] };
}

/** Kembalikan isi sebelum aksi massal; baris yang sudah diubah lagi sesudahnya dibiarkan. */
export function undoBulk(undo) {
  let restored = 0;
  let kept = 0;
  for (const { entity, rows } of undo) {
    const by = new Map(rows.map((r) => [r.id, r]));
    const done = writeMany(entity, (row) => {
      const r = by.get(row.id);
      if (!r) return null;
      return same(pick(row, r.after), r.after) ? r.before : null;
    });
    restored += done.rows.length;
    kept += rows.length - done.rows.length;
  }
  return { restored, kept };
}
