/**
 * releaseKitService — Listing Vault (marketing) & Release Bundle Checklist (produksi).
 *
 * Tidak menambah entitas baru: hanya memakai API publik storageService.
 *  - Listing Vault  → field `listing` pada record `marketing_kits` (satu kit per font;
 *                     kit dibuat bila belum ada, X-Ray hanya memperbarui `tech_facts`).
 *  - Bundle checklist → field `release_checklist` pada record `fonts`.
 * Keduanya ikut Export/Import backup JSON dan terhapus bersama font.
 */
import { openQcAlerts } from './qcAlerts.js';
import storage from './storageService.js';

// ---------------------------------------------------------------------------
// Listing Vault
// ---------------------------------------------------------------------------
export const LISTING_TEXT_FIELDS = ['display_title', 'tagline', 'short_desc', 'long_desc', 'pairing'];
/** Batas karakter yang disarankan (umum di marketplace). */
export const LISTING_LIMITS = { display_title: 80, tagline: 120, short_desc: 300 };
export const ASSET_KINDS = ['cover', 'specimen', 'metadata'];
export const ASSET_STATUS = ['NONE', 'DRAFT', 'REVISION', 'READY'];
export const TAG_LIMIT = 40;

export function emptyListing() {
  return {
    display_title: '',
    tagline: '',
    short_desc: '',
    long_desc: '',
    bullets: [],
    tags: [],
    pairing: '',
    assets: {}, // { [channelId]: { cover, specimen, metadata } }
    updated_at: null,
  };
}

export function readListing(kit) {
  const l = kit?.listing ?? {};
  return {
    ...emptyListing(),
    ...l,
    bullets: Array.isArray(l.bullets) ? l.bullets : [],
    tags: Array.isArray(l.tags) ? l.tags : [],
    assets: l.assets && typeof l.assets === 'object' ? l.assets : {},
  };
}

export function assetStatus(listing, channelId, kind) {
  const s = listing.assets?.[channelId]?.[kind];
  return ASSET_STATUS.includes(s) ? s : 'NONE';
}

function findKit(fontId) {
  return storage.list('marketing_kits', (k) => k.font_id === fontId)[0] ?? null;
}

/** Tulis listing; membuat kit marketing bila font belum punya. */
function writeListing(fontId, fn) {
  const kit = findKit(fontId);
  const listing = { ...fn(readListing(kit)), updated_at: new Date().toISOString() };
  if (kit) return storage.update('marketing_kits', kit.id, { listing });
  return storage.create('marketing_kits', { font_id: fontId, release_id: null, tech_facts: null, copy_drafts: [], status: 'DRAFT', listing });
}

/** Simpan master copy (teks, bullet, tag) tanpa menimpa status aset kanal. */
export function saveListingCopy(fontId, copy) {
  return writeListing(fontId, (stored) => ({
    ...stored,
    ...Object.fromEntries(LISTING_TEXT_FIELDS.map((k) => [k, String(copy[k] ?? '').trim()])),
    bullets: (copy.bullets ?? []).map((b) => String(b).trim()).filter(Boolean),
    tags: [...new Set((copy.tags ?? []).map((x) => String(x).trim()).filter(Boolean))].slice(0, TAG_LIMIT),
  }));
}

/** Ubah status satu aset (cover/specimen/metadata) pada satu kanal — langsung tersimpan. */
export function setAssetStatus(fontId, channelId, kind, status) {
  return writeListing(fontId, (stored) => ({
    ...stored,
    assets: { ...stored.assets, [channelId]: { ...(stored.assets[channelId] ?? {}), [kind]: status } },
  }));
}

/** Kelengkapan copy (7 bagian) + aset per kanal aktif (kanal non-PAUSED). */
export function listingProgress(listing, channels = []) {
  const copyDone = [
    ...LISTING_TEXT_FIELDS.map((k) => String(listing[k] ?? '').trim().length > 0),
    listing.bullets.length >= 3,
    listing.tags.length >= 5,
  ];
  const active = channels.filter((c) => c.status !== 'PAUSED');
  const assetCells = active.flatMap((c) => ASSET_KINDS.map((k) => assetStatus(listing, c.id, k)));
  const copy = { done: copyDone.filter(Boolean).length, total: copyDone.length };
  const assets = { done: assetCells.filter((s) => s === 'READY').length, total: assetCells.length };
  const total = copy.total + assets.total;
  const pct = total ? Math.round(((copy.done + assets.done) / total) * 100) : 0;
  return { copy, assets, pct, channels: active.length };
}

/** Kanal siap rilis = cover, specimen & metadata semuanya READY. */
export function channelReady(listing, channelId) {
  return ASSET_KINDS.every((k) => assetStatus(listing, channelId, k) === 'READY');
}

// ---------------------------------------------------------------------------
// Release Bundle Checklist
// ---------------------------------------------------------------------------
export const CHECKLIST_GROUPS = [
  { id: 'naming', items: ['version_consistent', 'naming_consistent'] },
  { id: 'files', items: ['formats_complete', 'family_complete'] },
  { id: 'visual', items: ['specimen_ready', 'preview_ready'] },
  { id: 'license', items: ['license_included', 'qc_passed'] },
  { id: 'handover', items: ['listing_ready', 'handover_done'] },
];
export const CHECKLIST_ITEMS = CHECKLIST_GROUPS.flatMap((g) => g.items);
export const BUNDLE_STATES = ['NOT_STARTED', 'IN_PROGRESS', 'COMPLETE', 'RELEASE_READY'];

export function readChecklist(font) {
  const c = font?.release_checklist ?? {};
  return { items: c.items && typeof c.items === 'object' ? c.items : {}, note: c.note ?? '', ready_at: c.ready_at ?? null };
}

export function checklistProgress(font) {
  const { items, ready_at } = readChecklist(font);
  const done = CHECKLIST_ITEMS.filter((k) => items[k]?.done).length;
  const total = CHECKLIST_ITEMS.length;
  const pct = Math.round((done / total) * 100);
  const state = ready_at && done === total ? 'RELEASE_READY' : done === total ? 'COMPLETE' : done > 0 ? 'IN_PROGRESS' : 'NOT_STARTED';
  return { done, total, pct, state };
}

function patchChecklist(fontId, fn) {
  const font = storage.get('fonts', fontId);
  if (!font) return null;
  const next = fn(readChecklist(font));
  return storage.update('fonts', fontId, { release_checklist: next });
}

export function toggleChecklistItem(fontId, key, done) {
  return patchChecklist(fontId, (c) => {
    const items = { ...c.items, [key]: { done, at: done ? new Date().toISOString() : null } };
    // Item dibuka lagi → status "siap edar" gugur.
    return { ...c, items, ready_at: done ? c.ready_at : null };
  });
}

export function setChecklistNote(fontId, note) {
  return patchChecklist(fontId, (c) => ({ ...c, note }));
}

export function setBundleReady(fontId, ready) {
  return patchChecklist(fontId, (c) => ({ ...c, ready_at: ready ? new Date().toISOString() : null }));
}

/**
 * Sinyal otomatis dari data yang sudah ada — hanya saran, centang tetap manual.
 * tone: 'ok' | 'warn' | 'info'; key + params → teks i18n `bundle.sig_*`.
 */
export function bundleSignals(font, { releases = [], kit = null, notes = [] } = {}) {
  const styles = font.styles ?? [];
  const fontReleases = releases.filter((r) => r.font_id === font.id);
  const latestByStyle = styles
    .map((s) => fontReleases.find((r) => r.id === s.latest_release_id) ?? null)
    .filter(Boolean);
  const versions = [...new Set(latestByStyle.map((r) => r.version).filter(Boolean))];
  const listing = readListing(kit);
  const active = (font.channels ?? []).filter((c) => c.status !== 'PAUSED');
  const readyCount = (kind) => active.filter((c) => assetStatus(listing, c.id, kind) === 'READY').length;
  const formats = [...new Set(styles.map((s) => s.format).filter(Boolean))];
  const withFile = styles.filter((s) => s.binary_key).length;
  const withPs = styles.filter((s) => s.postscript_name).length;
  const xrayPass = styles.filter((s) => s.xray_status === 'PASS').length;
  const xrayFail = styles.filter((s) => s.xray_status === 'FAIL').length;
  const facts = kit?.tech_facts ?? null;
  const handovers = notes.filter((n) => n.font_id === font.id && n.type === 'HANDOVER').length;
  const openAlerts = openQcAlerts(notes.filter((n) => n.font_id === font.id), [font]).length;
  const progress = listingProgress(listing, font.channels ?? []);

  const sig = (tone, key, params = {}) => ({ tone, key, params });
  return {
    version_consistent: !font.current_version
      ? sig('warn', 'no_version')
      : versions.length > 1
        ? sig('warn', 'version_mixed', { list: versions.join(', ') })
        : versions.length === 1 && versions[0] !== font.current_version
          ? sig('warn', 'version_mismatch', { file: versions[0], catalog: font.current_version })
          : sig('ok', 'version_ok', { version: font.current_version }),
    naming_consistent: !styles.length
      ? sig('warn', 'no_styles')
      : withPs === styles.length
        ? sig('ok', 'naming_ok', { n: styles.length })
        : sig('info', 'naming_partial', { done: withPs, total: styles.length }),
    formats_complete: formats.length ? sig(formats.length > 1 ? 'ok' : 'info', 'formats', { list: formats.join(' · ') }) : sig('warn', 'formats_none'),
    family_complete: !styles.length
      ? sig('warn', 'no_styles')
      : sig(withFile === styles.length ? 'ok' : 'info', 'family_files', { done: withFile, total: styles.length }),
    specimen_ready: active.length ? sig(readyCount('specimen') === active.length ? 'ok' : 'info', 'assets_ready', { done: readyCount('specimen'), total: active.length }) : sig('warn', 'no_channels'),
    preview_ready: active.length ? sig(readyCount('cover') === active.length ? 'ok' : 'info', 'assets_ready', { done: readyCount('cover'), total: active.length }) : sig('warn', 'no_channels'),
    license_included: facts?.license || facts?.license_url ? sig('ok', 'license_found') : sig('info', 'license_missing'),
    qc_passed: openAlerts
      ? sig('warn', 'qc_alerts', { n: openAlerts })
      : xrayFail
        ? sig('warn', 'qc_fail', { n: xrayFail })
        : xrayPass && xrayPass === styles.length
          ? sig('ok', 'qc_pass', { n: xrayPass })
          : sig('info', 'qc_partial', { done: xrayPass, total: styles.length }),
    listing_ready: sig(progress.pct === 100 ? 'ok' : progress.pct >= 50 ? 'info' : 'warn', 'listing', { pct: progress.pct }),
    handover_done: handovers ? sig('ok', 'handover_notes', { n: handovers }) : sig('info', 'handover_none'),
  };
}
