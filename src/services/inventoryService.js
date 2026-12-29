/**
 * inventoryService — kolom, kelengkapan, dan pengisian link massal untuk tampilan tabel Katalog.
 *
 * Tabel ini tidak punya data sendiri: semua sel menulis ke record font yang sama dengan Katalog,
 * Kanal Marketplace, Jadwal, dan harga rilis. Field yang hanya ada di sini (`has_demo`,
 * `asset_url`, `thumbnail_url`) ikut tersinkron lewat kolom `extra`.
 */
import { CHANNEL_PRESETS, makeChannel } from '../data/channelPresets.js';
import { undoBulk, writeMany } from './bulkService.js';
import { addChannel, CatalogError, updateChannel, updateFont } from './catalogService.js';
import { latestSummaries } from './coverageService.js';
import { assertChannelRelease, fontPrices, fontTier, isLegacyFont, readPolicy, readRules, saveFontPrices } from './releaseGate.js';
import storage from './storageService.js';

const URL_MAX = 500;
const lc = (s) => String(s ?? '').trim().toLowerCase();

/** Toko & showcase bawaan yang punya kolom link; Instagram/Pinterest tetap di detail font. */
const PRESET_KEYS = ['creative_market', 'creative_fabrica', 'gumroad', 'envato_elements', 'myfonts', 'inviline_web', 'behance'];
export const PRESET_COLUMNS = PRESET_KEYS.map((k) => {
  const p = CHANNEL_PRESETS.find((x) => x.key === k);
  return { id: k, kind: 'channel', preset_key: k, name: p.name, group: p.group };
});
const EXTRA_CHANNEL = '1001 Fonts';
const customColumn = (name, group = 'MARKETPLACE') => ({ id: `name:${lc(name)}`, kind: 'channel', preset_key: null, name, group });
/** Link milik font, bukan kanal. Label: `inv.col_<id>`. */
export const FIELD_COLUMNS = ['asset_url', 'thumbnail_url'].map((id) => ({ id, kind: 'field' }));

/** Kolom link: kanal bawaan, kanal buatan tim yang dipakai di katalog, lalu folder aset & thumbnail. */
export function linkColumns(fonts) {
  const custom = new Map([[lc(EXTRA_CHANNEL), customColumn(EXTRA_CHANNEL)]]);
  for (const f of fonts) for (const c of f.channels ?? []) if (!c.preset_key && lc(c.name) && !custom.has(lc(c.name))) custom.set(lc(c.name), customColumn(c.name.trim(), c.group));
  return [...PRESET_COLUMNS, ...custom.values(), ...FIELD_COLUMNS];
}

export const channelOf = (font, col) =>
  (font.channels ?? []).find((c) => (col.preset_key ? c.preset_key === col.preset_key : !c.preset_key && lc(c.name) === lc(col.name))) ?? null;
export const linkOf = (font, col) => (col.kind === 'field' ? font[col.id] : channelOf(font, col)?.url) || '';

/** "creativemarket.com/x" → "https://creativemarket.com/x"; kosong = hapus link. */
export function cleanUrl(text) {
  const s = String(text ?? '').trim();
  if (!s) return '';
  const url = /^[a-z][a-z\d+.-]*:/i.test(s) ? s : `https://${s}`;
  if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url) || !URL.canParse(url) || url.length > URL_MAX) throw new CatalogError('LINK_INVALID');
  return url;
}

export function saveLink(fontId, col, text) {
  const url = cleanUrl(text);
  if (col.kind === 'field') return updateFont(fontId, { [col.id]: url || null });
  const channel = channelOf(storage.get('fonts', fontId), col);
  if (channel) return updateChannel(fontId, channel.id, { url });
  return url ? addChannel(fontId, { preset_key: col.preset_key, name: col.name, group: col.group, url }) : null;
}

// ---------------------------------------------------------------------------
// Harga & angka dari file font
// ---------------------------------------------------------------------------
/** Map id font → { price, custom, glyphs }. `price` null = tier belum diketahui. */
export function inventoryFacts(fonts, releases) {
  const ctx = { releases, rules: readRules() };
  const policy = readPolicy();
  return new Map(fonts.map((f) => {
    const p = fontPrices(f, fontTier(f, ctx).tier, policy);
    const counts = latestSummaries(f, releases).map((e) => e.summary.metadata?.glyph_count).filter(Number.isFinite);
    return [f.id, { price: p?.prices.desktop ?? null, custom: Boolean(p?.custom.includes('desktop')), glyphs: counts.length ? Math.min(...counts) : null }];
  }));
}

/** Harga desktop khusus font ini; kosong = kembali ke harga tier. Harga lain tidak berubah. */
export function saveDesktopPrice(fontId, text) {
  const font = storage.get('fonts', fontId);
  const { tier } = fontTier(font, { releases: storage.list('font_releases_and_xray'), rules: readRules() });
  const policy = readPolicy();
  const now = fontPrices(font, tier, policy);
  const base = fontPrices({ ...font, pricing: null }, tier, policy);
  if (!now) return null;
  const s = String(text ?? '').trim().replace(/^\$\s*/, '').replace(',', '.');
  return saveFontPrices(fontId, { ...now.prices, desktop: s === '' ? base.prices.desktop : Number(s) });
}

// ---------------------------------------------------------------------------
// Kelengkapan
// ---------------------------------------------------------------------------
/** Kolom non-link yang bisa disaring "belum ada" → `inv.col_<id>`. */
export const PLAIN_COLUMNS = ['price', 'launch', 'demo'];

export function isFilled(font, col, facts) {
  if (col === 'price') return facts?.price != null;
  if (col === 'launch') return Boolean(font.schedule?.target_launch_date);
  if (col === 'demo') return font.has_demo === true;
  return Boolean(linkOf(font, col));
}

// ---------------------------------------------------------------------------
// Tempel banyak link
// ---------------------------------------------------------------------------
const nameKey = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Kunci nama → font; nama kembar tidak dicocokkan otomatis (null). */
function indexNames(fonts) {
  const map = new Map();
  for (const f of fonts) {
    const k = nameKey(f.name);
    if (k) map.set(k, map.has(k) ? null : f);
  }
  return map;
}

/** Cari nama font sebagai kata utuh di alamat link; nama terpanjang menang. */
function fontInUrl(url, names) {
  let path = new URL(url).pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    /* alamat dengan % yang tidak valid dibaca apa adanya */
  }
  let best = '';
  for (const part of path.split('/')) {
    const words = part.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    for (let i = 0; i < words.length; i += 1) {
      let k = '';
      for (let j = i; j < words.length; j += 1) {
        k += words[j];
        if (k.length > best.length && names.has(k)) best = k;
      }
    }
  }
  return names.get(best) ?? null;
}

/** Status baris pratinjau → `inv.row_<STATUS>`. Hanya NEW & REPLACE yang disimpan. */
export const LINK_ROW_STATUS = ['NEW', 'REPLACE', 'SAME', 'DUPLICATE', 'NO_FONT', 'BAD_LINK'];

/**
 * Satu baris = satu link, boleh didahului nama font atau kode INV (dipisah tab, koma, atau spasi).
 * `picks` = { [nomor baris]: id font } pilihan manual di pratinjau.
 */
export function parseLinks(text, col, fonts, picks = {}) {
  const names = indexNames(fonts);
  const byId = new Map(fonts.map((f) => [f.id, f]));
  const byCode = new Map(fonts.map((f) => [f.tracking_code, f]));
  const taken = new Set();
  return String(text ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).map((raw, i) => {
    const found = raw.match(/https?:\/\/[^\s"']+/i)?.[0].replace(/[,;]+$/, '');
    let url;
    try {
      url = cleanUrl(found);
    } catch {
      url = '';
    }
    if (!url) return { i, raw, url: '', font: null, status: 'BAD_LINK' };
    const label = raw.replace(found, '').replace(/["']/g, '').trim();
    const code = label.match(/INV-\d{3,}/i)?.[0].toUpperCase();
    const font = byId.get(picks[i]) ?? byCode.get(code) ?? names.get(nameKey(label)) ?? fontInUrl(url, names);
    if (!font) return { i, raw, url, font: null, status: 'NO_FONT' };
    if (taken.has(font.id)) return { i, raw, url, font, status: 'DUPLICATE' };
    taken.add(font.id);
    const old = linkOf(font, col);
    return { i, raw, url, font, old, status: old === url ? 'SAME' : old ? 'REPLACE' : 'NEW' };
  });
}

/**
 * Simpan link hasil pratinjau dalam satu tulisan. `live`: tandai kanal Tayang tanpa mengarang
 * tanggal tayang; font yang belum lolos syarat rilis tetap mendapat link, statusnya dibiarkan.
 */
export function applyLinks(col, rows, { live = false } = {}) {
  const urls = new Map(rows.filter((r) => r.status === 'NEW' || r.status === 'REPLACE' || (live && r.status === 'SAME')).map((r) => [r.font.id, r.url]));
  const policy = readPolicy();
  let held = 0;
  const done = writeMany('fonts', (font) => {
    const url = urls.get(font.id);
    if (!url) return null;
    if (col.kind === 'field') return font[col.id] === url ? null : { [col.id]: url };
    const old = channelOf(font, col);
    let next = { ...(old ?? makeChannel({ preset_key: col.preset_key, name: col.name, group: col.group })), url };
    if (live && next.status !== 'LIVE') {
      const shown = { ...next, status: 'LIVE' };
      try {
        if (!isLegacyFont(font, policy)) assertChannelRelease(font, old, shown);
        next = shown;
      } catch {
        held += 1;
      }
    }
    if (old && old.url === next.url && old.status === next.status) return null;
    return { channels: old ? font.channels.map((c) => (c === old ? next : c)) : [...(font.channels ?? []), next] };
  });
  return { changed: done.rows.length, held, undo: [done] };
}

export { undoBulk };
