/**
 * workspaceService — paket JSON terpadu untuk data modul tambahan.
 *
 * Satu berkas (`kind: 'workspace-modules'`) berisi:
 *  - per font: override Glyph Coverage (`glyph_coverage`), Release Checklist
 *    (`release_checklist`), Listing Vault (`marketing_kits.listing`) dan
 *    Royalty Ledger (`ledger`);
 *  - Trend Radar (`trend_radar`) dan status tinjauan kanibalisasi (`cannibal_reviews`).
 *
 * Tidak mengubah format data maupun storageService: hanya membaca/menulis lewat
 * API publik (list/get/update/create/getPref/setPref) dan pembaca/sanitizer
 * yang sudah ada di service modul. Impor selalu dua langkah: `planWorkspaceImport`
 * memvalidasi & menghitung tanpa menulis; `applyWorkspaceImport` menggabungkan
 * (bukan menimpa) dengan pencegahan duplikat.
 */
import storage from './storageService.js';
import { readCoverage, normalizeChars, PRIORITY_LEVELS } from './coverageService.js';
import { readChecklist, readListing, CHECKLIST_ITEMS, LISTING_TEXT_FIELDS, ASSET_KINDS, ASSET_STATUS, TAG_LIMIT } from './releaseKitService.js';
import { readLedger, sanitizeRoyalty, sanitizeLicense } from './ledgerService.js';
import { readTrends, sanitizeTrend, applyTrendImport } from './trendService.js';
import { readReviews, REVIEW_STATUS } from './cannibalService.js';
import { WORKSPACE_SECTIONS } from './foundryDefs.js';

export { WORKSPACE_SECTIONS, WORKSPACE_ERRORS } from './foundryDefs.js';

export const WORKSPACE_KIND = 'workspace-modules';
export const WORKSPACE_VERSION = 1;
export const WORKSPACE_FILE_LIMIT = 10 * 1024 * 1024;

const REVIEW_PREF = 'cannibal_reviews';
const MAX_FONTS = 2000;
const fail = (code) => Object.assign(new Error(code), { code });
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const isoOrNull = (v) => (typeof v === 'string' && !Number.isNaN(new Date(v).getTime()) ? v : null);
const newer = (a, b) => String(a ?? '') > String(b ?? '');

// ---------------------------------------------------------------------------
// Sanitizer per bagian (ketat; data asing dibuang)
// ---------------------------------------------------------------------------
function cleanCoverage(raw) {
  if (!isObj(raw)) return null;
  const base = readCoverage({ glyph_coverage: raw });
  const priority = base.priority
    .map((p) => {
      const chars = normalizeChars(p.chars);
      if (!chars) return null;
      return {
        id: typeof p.id === 'string' && /^[A-Za-z0-9_-]{3,64}$/.test(p.id) ? p.id : `pg_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        chars,
        level: PRIORITY_LEVELS.includes(p.level) ? p.level : 'MEDIUM',
        note: str(p.note, 300),
        done: p.done === true,
        created_at: isoOrNull(p.created_at) ?? new Date().toISOString(),
        done_at: p.done === true ? isoOrNull(p.done_at) : null,
      };
    })
    .filter(Boolean)
    .slice(0, 500);
  return { ...base, priority, note: base.note.slice(0, 2000), updated_at: isoOrNull(base.updated_at) };
}

function cleanChecklist(raw) {
  if (!isObj(raw)) return null;
  const c = readChecklist({ release_checklist: raw });
  const items = {};
  for (const k of CHECKLIST_ITEMS) {
    const it = c.items[k];
    if (isObj(it) && typeof it.done === 'boolean') items[k] = { done: it.done, at: it.done ? isoOrNull(it.at) : null };
  }
  return { items, note: str(c.note, 2000), ready_at: isoOrNull(c.ready_at) };
}

function cleanListing(raw, channelIds) {
  if (!isObj(raw)) return null;
  const l = readListing({ listing: raw });
  const out = {};
  for (const k of LISTING_TEXT_FIELDS) out[k] = str(l[k], k === 'long_desc' ? 6000 : 600);
  out.bullets = l.bullets.map((b) => str(b, 300)).filter(Boolean).slice(0, 20);
  out.tags = [...new Set(l.tags.map((x) => str(x, 60)).filter(Boolean))].slice(0, TAG_LIMIT);
  out.assets = {};
  for (const [ch, kinds] of Object.entries(l.assets)) {
    if (!channelIds.has(ch) || !isObj(kinds)) continue;
    const cell = {};
    for (const k of ASSET_KINDS) if (ASSET_STATUS.includes(kinds[k])) cell[k] = kinds[k];
    if (Object.keys(cell).length) out.assets[ch] = cell;
  }
  out.updated_at = isoOrNull(l.updated_at);
  return out;
}

// ---------------------------------------------------------------------------
// Penggabungan (tanpa duplikat)
// ---------------------------------------------------------------------------
const sameText = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

function mergeCoverage(cur, inc) {
  let changes = 0;
  let dupes = 0;
  const blocks = { ...cur.blocks };
  for (const [k, v] of Object.entries(inc.blocks)) if (v !== 'AUTO' && blocks[k] !== v) ((blocks[k] = v), changes++);
  const languages = { ...cur.languages };
  for (const [k, v] of Object.entries(inc.languages)) if (v !== 'AUTO' && languages[k] !== v) ((languages[k] = v), changes++);
  const priority = cur.priority.slice();
  for (const p of inc.priority) {
    const i = priority.findIndex((x) => x.id === p.id || (x.chars === p.chars && x.level === p.level));
    if (i < 0) {
      priority.push(p);
      changes++;
    } else if (p.done && !priority[i].done) {
      priority[i] = { ...priority[i], done: true, done_at: p.done_at };
      changes++;
    } else dupes++;
  }
  const note = inc.note && !sameText(inc.note, cur.note) ? inc.note : cur.note;
  if (note !== cur.note) changes++;
  return { next: { blocks, languages, priority, note, updated_at: new Date().toISOString() }, changes, dupes };
}

function mergeChecklist(cur, inc) {
  let changes = 0;
  let dupes = 0;
  const items = { ...cur.items };
  for (const [k, it] of Object.entries(inc.items)) {
    const mine = items[k];
    if (!mine) {
      items[k] = it;
      changes++;
    } else if (mine.done === it.done) dupes++;
    else if (newer(it.at, mine.at) || (it.done && !mine.at)) {
      items[k] = it;
      changes++;
    } else dupes++;
  }
  const note = inc.note && !sameText(inc.note, cur.note) ? inc.note : cur.note;
  if (note !== cur.note) changes++;
  const allDone = CHECKLIST_ITEMS.every((k) => items[k]?.done);
  const ready_at = allDone ? (cur.ready_at ?? inc.ready_at) : null;
  if (ready_at !== cur.ready_at) changes++;
  return { next: { items, note, ready_at }, changes, dupes };
}

function mergeListing(cur, inc) {
  let changes = 0;
  let dupes = 0;
  const next = { ...cur };
  for (const k of LISTING_TEXT_FIELDS) {
    if (!inc[k]) continue;
    if (sameText(inc[k], cur[k])) dupes++;
    else {
      next[k] = inc[k];
      changes++;
    }
  }
  const union = (a, b, limit) => {
    const seen = new Set(a.map((x) => x.toLowerCase()));
    const add = b.filter((x) => !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
    dupes += b.length - add.length;
    changes += add.length;
    return [...a, ...add].slice(0, limit);
  };
  next.bullets = union(cur.bullets, inc.bullets, 20);
  next.tags = union(cur.tags, inc.tags, TAG_LIMIT);
  const assets = { ...cur.assets };
  for (const [ch, cell] of Object.entries(inc.assets)) {
    const mine = { ...(assets[ch] ?? {}) };
    for (const [k, s] of Object.entries(cell)) {
      if (s === 'NONE' || mine[k] === s) continue;
      mine[k] = s;
      changes++;
    }
    assets[ch] = mine;
  }
  next.assets = assets;
  return { next: { ...next, updated_at: new Date().toISOString() }, changes, dupes };
}

/** Kunci isi untuk mendeteksi entri ledger kembar dengan id berbeda. */
const royaltySig = (r) => [r.period, r.channel.toLowerCase(), r.units, r.amount, r.currency].join('|');
const licenseSig = (l) => [l.client.toLowerCase(), l.type, l.start_date, l.end_date, l.fee, l.currency, l.contract_ref.toLowerCase()].join('|');
const stripTs = ({ updated_at, created_at, ...rest }) => JSON.stringify(rest);

function mergeEntries(list, incoming, sig) {
  const out = list.slice();
  let changes = 0;
  let dupes = 0;
  for (const e of incoming) {
    const i = out.findIndex((x) => x.id === e.id);
    if (i >= 0) {
      if (stripTs(out[i]) === stripTs(e)) dupes++;
      else {
        out[i] = { ...e, created_at: out[i].created_at ?? e.created_at };
        changes++;
      }
    } else if (out.some((x) => sig(x) === sig(e))) dupes++;
    else {
      out.push(e);
      changes++;
    }
  }
  return { next: out, changes, dupes };
}

// ---------------------------------------------------------------------------
// Ekspor
// ---------------------------------------------------------------------------
function hasCoverage(c) {
  return c.priority.length || c.note || Object.values(c.blocks).some((v) => v !== 'AUTO') || Object.values(c.languages).some((v) => v !== 'AUTO');
}
function hasChecklist(c) {
  return Object.keys(c.items).length || c.note || c.ready_at;
}
function hasListing(l) {
  return LISTING_TEXT_FIELDS.some((k) => l[k]) || l.bullets.length || l.tags.length || Object.keys(l.assets).length;
}

export function exportWorkspace(fonts, kits) {
  const rows = [];
  for (const f of fonts) {
    const kit = kits.find((k) => k.font_id === f.id) ?? null;
    const coverage = readCoverage(f);
    const checklist = readChecklist(f);
    const listing = readListing(kit);
    const ledger = readLedger(f);
    const row = { font_id: f.id, tracking_code: f.tracking_code, name: f.name };
    if (hasCoverage(coverage)) row.coverage = coverage;
    if (hasChecklist(checklist)) row.checklist = checklist;
    if (hasListing(listing)) row.listing = listing;
    if (ledger.royalties.length || ledger.licenses.length) row.ledger = ledger;
    if (Object.keys(row).length > 3) rows.push(row);
  }
  return {
    app: 'inviline-foundry-os',
    kind: WORKSPACE_KIND,
    version: WORKSPACE_VERSION,
    exported_at: new Date().toISOString(),
    fonts: rows,
    trends: readTrends(),
    reviews: readReviews(),
  };
}

/** Hitungan isi paket (untuk toast). */
export function workspaceCounts(pkg) {
  const c = Object.fromEntries(WORKSPACE_SECTIONS.map((s) => [s, 0]));
  for (const f of pkg.fonts ?? []) {
    if (f.coverage) c.coverage++;
    if (f.checklist) c.checklist++;
    if (f.listing) c.listing++;
    if (f.ledger) c.ledger += f.ledger.royalties.length + f.ledger.licenses.length;
  }
  c.trends = (pkg.trends ?? []).length;
  c.reviews = Object.keys(pkg.reviews ?? {}).length;
  return c;
}

export function downloadWorkspace(fonts, kits) {
  const data = exportWorkspace(fonts, kits);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `inviline-workspace-${data.exported_at.slice(0, 19).replace(/[:T]/g, '-')}.json`;
  a.click();
  URL.revokeObjectURL(url);
  return data;
}

// ---------------------------------------------------------------------------
// Impor (rencana → terapkan)
// ---------------------------------------------------------------------------
/**
 * Validasi & hitung tanpa menulis. Font dicocokkan lewat id lalu tracking code;
 * blok font yang sama muncul dua kali digabung. Mengembalikan rencana lengkap.
 */
export function planWorkspaceImport(text, fonts, kits) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw fail('IMPORT_JSON');
  }
  if (!isObj(parsed) || parsed.app !== 'inviline-foundry-os' || parsed.kind !== WORKSPACE_KIND) throw fail('IMPORT_KIND');
  if (Number(parsed.version) > WORKSPACE_VERSION) throw fail('IMPORT_VERSION');
  if (parsed.fonts != null && !Array.isArray(parsed.fonts)) throw fail('IMPORT_KIND');

  const idMap = new Map(); // id font di berkas → id lokal (untuk kunci tinjauan)
  const perFont = new Map(); // id lokal → { coverage, checklist, listing, royalties, licenses }
  let skippedFonts = 0;
  let invalid = 0;
  let mergedBlocks = 0;

  for (const block of (parsed.fonts ?? []).slice(0, MAX_FONTS)) {
    if (!isObj(block)) {
      invalid++;
      continue;
    }
    const font =
      fonts.find((f) => typeof block.font_id === 'string' && f.id === block.font_id) ??
      fonts.find((f) => typeof block.tracking_code === 'string' && f.tracking_code === block.tracking_code) ??
      null;
    if (!font) {
      skippedFonts++;
      continue;
    }
    if (typeof block.font_id === 'string') idMap.set(block.font_id, font.id);
    const channelIds = new Set((font.channels ?? []).map((c) => c.id));
    if (perFont.has(font.id)) mergedBlocks++;
    const cur = perFont.get(font.id) ?? { coverage: null, checklist: null, listing: null, royalties: [], licenses: [] };

    if (block.coverage != null) {
      const c = cleanCoverage(block.coverage);
      if (c) cur.coverage = cur.coverage ? mergeCoverage(cur.coverage, c).next : c;
      else invalid++;
    }
    if (block.checklist != null) {
      const c = cleanChecklist(block.checklist);
      if (c) cur.checklist = cur.checklist ? mergeChecklist(cur.checklist, c).next : c;
      else invalid++;
    }
    if (block.listing != null) {
      const l = cleanListing(block.listing, channelIds);
      if (l) cur.listing = cur.listing ? mergeListing(cur.listing, l).next : l;
      else invalid++;
    }
    if (block.ledger != null) {
      const led = isObj(block.ledger) ? block.ledger : {};
      for (const r of Array.isArray(led.royalties) ? led.royalties.slice(0, 5000) : []) {
        const clean = sanitizeRoyalty(r);
        if (clean) cur.royalties.push(clean);
        else invalid++;
      }
      for (const l of Array.isArray(led.licenses) ? led.licenses.slice(0, 2000) : []) {
        const clean = sanitizeLicense(l);
        if (clean) cur.licenses.push(clean);
        else invalid++;
      }
    }
    perFont.set(font.id, cur);
  }

  // Trend Radar: id sama → update; nama sama (beda id) → dipetakan ke tren lama.
  const existingTrends = readTrends();
  const trends = [];
  for (const raw of Array.isArray(parsed.trends) ? parsed.trends.slice(0, 1000) : []) {
    const clean = sanitizeTrend(raw);
    if (!clean) {
      invalid++;
      continue;
    }
    const byName = existingTrends.find((x) => x.id !== clean.id && sameText(x.name, clean.name));
    const entry = byName ? { ...clean, id: byName.id } : clean;
    const i = trends.findIndex((x) => x.id === entry.id);
    if (i >= 0) trends[i] = entry;
    else trends.push(entry);
  }

  // Tinjauan kanibalisasi: kunci dipetakan ke id font lokal; keduanya harus ada.
  const localIds = new Set(fonts.map((f) => f.id));
  const reviews = {};
  for (const [key, val] of Object.entries(isObj(parsed.reviews) ? parsed.reviews : {}).slice(0, 5000)) {
    const [a, b] = key.split('__').map((x) => idMap.get(x) ?? x);
    if (!a || !b || a === b || !localIds.has(a) || !localIds.has(b) || !isObj(val) || !REVIEW_STATUS.includes(val.status)) {
      invalid++;
      continue;
    }
    reviews[a < b ? `${a}__${b}` : `${b}__${a}`] = { status: val.status, note: str(val.note, 500), updated_at: isoOrNull(val.updated_at) ?? new Date().toISOString() };
  }

  // Pratinjau: hitung perubahan & duplikat terhadap data lokal saat ini.
  const preview = previewChanges({ perFont, trends, reviews }, fonts, kits);
  return { perFont, trends, reviews, skippedFonts, invalid, mergedBlocks, ...preview };
}

/** Hitungan per bagian: { changes, dupes } — tanpa menulis. */
function previewChanges({ perFont, trends, reviews }, fonts, kits) {
  const sections = Object.fromEntries(WORKSPACE_SECTIONS.map((s) => [s, { changes: 0, dupes: 0, fonts: 0 }]));
  const add = (id, res) => {
    sections[id].changes += res.changes;
    sections[id].dupes += res.dupes;
    if (res.changes) sections[id].fonts += 1;
  };
  for (const [fontId, inc] of perFont) {
    const font = fonts.find((f) => f.id === fontId);
    const kit = kits.find((k) => k.font_id === fontId) ?? null;
    if (inc.coverage) add('coverage', mergeCoverage(readCoverage(font), inc.coverage));
    if (inc.checklist) add('checklist', mergeChecklist(readChecklist(font), inc.checklist));
    if (inc.listing) add('listing', mergeListing(readListing(kit), inc.listing));
    if (inc.royalties.length || inc.licenses.length) {
      const cur = readLedger(font);
      const r = mergeEntries(cur.royalties, inc.royalties, royaltySig);
      const l = mergeEntries(cur.licenses, inc.licenses, licenseSig);
      add('ledger', { changes: r.changes + l.changes, dupes: r.dupes + l.dupes });
    }
  }
  const existing = readTrends();
  for (const tr of trends) {
    const cur = existing.find((x) => x.id === tr.id);
    if (cur && stripTs(cur) === stripTs(tr)) sections.trends.dupes++;
    else sections.trends.changes++;
  }
  const curReviews = readReviews();
  for (const [key, val] of Object.entries(reviews)) {
    const cur = curReviews[key];
    if (cur && cur.status === val.status && (cur.note ?? '') === val.note) sections.reviews.dupes++;
    else if (cur && newer(cur.updated_at, val.updated_at)) sections.reviews.dupes++;
    else sections.reviews.changes++;
  }
  const total = Object.values(sections).reduce((a, s) => a + s.changes, 0);
  const dupes = Object.values(sections).reduce((a, s) => a + s.dupes, 0);
  return { sections, total, dupes };
}

/**
 * Terapkan rencana untuk bagian terpilih. Data lokal digabung (tidak ditimpa);
 * entri kembar dilewati. Mengembalikan jumlah perubahan yang ditulis.
 */
export function applyWorkspaceImport(plan, selected = WORKSPACE_SECTIONS) {
  const on = new Set(selected);
  let written = 0;
  for (const [fontId, inc] of plan.perFont) {
    const font = storage.get('fonts', fontId);
    if (!font) continue;
    const patch = {};
    if (on.has('coverage') && inc.coverage) {
      const r = mergeCoverage(readCoverage(font), inc.coverage);
      if (r.changes) ((patch.glyph_coverage = r.next), (written += r.changes));
    }
    if (on.has('checklist') && inc.checklist) {
      const r = mergeChecklist(readChecklist(font), inc.checklist);
      if (r.changes) ((patch.release_checklist = r.next), (written += r.changes));
    }
    if (on.has('ledger') && (inc.royalties.length || inc.licenses.length)) {
      const cur = readLedger(font);
      const r = mergeEntries(cur.royalties, inc.royalties, royaltySig);
      const l = mergeEntries(cur.licenses, inc.licenses, licenseSig);
      if (r.changes || l.changes) ((patch.ledger = { royalties: r.next, licenses: l.next }), (written += r.changes + l.changes));
    }
    if (Object.keys(patch).length) storage.update('fonts', fontId, patch);

    if (on.has('listing') && inc.listing) {
      const kit = storage.list('marketing_kits', (k) => k.font_id === fontId)[0] ?? null;
      const r = mergeListing(readListing(kit), inc.listing);
      if (r.changes) {
        written += r.changes;
        if (kit) storage.update('marketing_kits', kit.id, { listing: r.next });
        else storage.create('marketing_kits', { font_id: fontId, release_id: null, tech_facts: null, copy_drafts: [], status: 'DRAFT', listing: r.next });
      }
    }
  }
  if (on.has('trends') && plan.trends.length) {
    const existing = readTrends();
    const changed = plan.trends.filter((tr) => {
      const cur = existing.find((x) => x.id === tr.id);
      return !cur || stripTs(cur) !== stripTs(tr);
    });
    if (changed.length) {
      applyTrendImport({ trends: changed });
      written += changed.length;
    }
  }
  if (on.has('reviews') && Object.keys(plan.reviews).length) {
    const all = { ...readReviews() };
    let n = 0;
    for (const [key, val] of Object.entries(plan.reviews)) {
      const cur = all[key];
      if (cur && ((cur.status === val.status && (cur.note ?? '') === val.note) || newer(cur.updated_at, val.updated_at))) continue;
      all[key] = val;
      n++;
    }
    if (n) {
      storage.setPref(REVIEW_PREF, all);
      written += n;
    }
  }
  return written;
}
