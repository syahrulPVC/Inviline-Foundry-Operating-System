/**
 * releaseGate — syarat sebelum kanal marketplace boleh Terjadwal/LIVE, tier font dari hasil
 * X-Ray, dan harga per tier.
 *
 * Aturannya (`release_policy`) adalah pengaturan workspace yang bisa diubah Lead/Admin di board
 * Guidelines. Harga khusus & izin rilis per font tersimpan di record font (`pricing`, `release_override`).
 * Syarat minimum tiap tier berasal dari `font_guidelines_rules` (salinan lokal: `guidelines_cache`).
 */
import storage from './storageService.js';
import { categoryKey } from '../data/categories.js';
import { canReview, isAdmin } from './accessPolicy.js';
import { getSession } from './authService.js';
import { buildProfile, compareProfiles, pairKey, readReviews, reviewOf } from './cannibalService.js';
import { latestSummaries } from './coverageService.js';
import { openQcAlerts } from './qcAlerts.js';
import { ASSET_KINDS, assetStatus, checklistProgress, listingProgress, readListing } from './releaseKitService.js';
import { SET_DEFS, TIERS } from './sketchDefs.js';

export const POLICY_PREF = 'release_policy';
export const RULES_PREF = 'guidelines_cache';

/** Syarat rilis → kunci i18n `gate.item_<id>`. */
export const GATE_ITEMS = ['qc', 'tier', 'cannibal', 'bundle', 'listing', 'pricing'];
/** Kolom harga per tier → `gate.price_<id>`. `family` dipakai mulai `family_min` style. */
export const PRICE_FIELDS = ['desktop', 'web', 'bundle', 'family'];
/** Lisensi dengan harga sama di semua tier → `gate.license_<id>`. */
export const LICENSE_FIELDS = ['social', 'epub', 'app', 'extended', 'digital_ads', 'corporate', 'worldwide'];
/** Sebab tier belum bisa dihitung → `gate.tier_<code>`. */
export const TIER_REASONS = ['NO_XRAY', 'NO_RULES', 'NO_CATEGORY', 'BELOW_LITE'];

export const DEFAULT_POLICY = Object.freeze({
  checks: Object.fromEntries(GATE_ITEMS.map((k) => [k, true])),
  lock_scheduled: true,
  min_tier: 'standard',
  /** Font yang dibuat sebelum tanggal ini tidak ditahan dan memakai harga Standard. */
  applies_from: '2026-12-28',
  family_min: 4,
  prices: {
    lite: { desktop: 19, web: 19, bundle: 29, family: 49 },
    standard: { desktop: 30, web: 30, bundle: 45, family: 75 },
    pro: { desktop: 39, web: 39, bundle: 59, family: 99 },
    extended: { desktop: 49, web: 49, bundle: 75, family: 125 },
  },
  licenses: { social: 149, epub: 199, app: 249, extended: 399, digital_ads: 499, corporate: 699, worldwide: 999 },
});

export class GateError extends Error {
  constructor(code, params = {}) {
    super(code);
    this.code = code;
    this.params = params;
  }
}

const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const isPrice = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 100000;
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const pickPrices = (fields, src, base) => Object.fromEntries(fields.map((k) => [k, isPrice(src?.[k]) ? src[k] : base[k]]));

/** Isi yang hilang atau rusak kembali ke bawaan, jadi gerbang tidak pernah terbuka karena data rusak. */
export function normalizePolicy(raw) {
  const p = isObj(raw) ? raw : {};
  const d = DEFAULT_POLICY;
  return {
    checks: Object.fromEntries(GATE_ITEMS.map((k) => [k, p.checks?.[k] !== false])),
    lock_scheduled: p.lock_scheduled !== false,
    min_tier: TIERS.includes(p.min_tier) ? p.min_tier : d.min_tier,
    applies_from: isDate(p.applies_from) ? p.applies_from : d.applies_from,
    family_min: Number.isInteger(p.family_min) && p.family_min >= 2 ? p.family_min : d.family_min,
    prices: Object.fromEntries(TIERS.map((t) => [t, pickPrices(PRICE_FIELDS, p.prices?.[t], d.prices[t])])),
    licenses: pickPrices(LICENSE_FIELDS, p.licenses, d.licenses),
    updated_at: p.updated_at ?? null,
    updated_by: p.updated_by ?? null,
  };
}

export const readPolicy = () => normalizePolicy(storage.getPref(POLICY_PREF, null));
export const readRules = () => {
  const r = storage.getPref(RULES_PREF, []);
  return Array.isArray(r) ? r : [];
};

/** Lead/Admin: mengubah harga & syarat, harga khusus, dan izin rilis. */
export const canManageRelease = (session = getSession()) => Boolean(session) && (isAdmin(session.role) || canReview(session.foundryRole));
function actor() {
  const session = getSession();
  if (!canManageRelease(session)) throw new GateError('RELEASE_POLICY_DENIED');
  return { at: new Date().toISOString(), by: session.email ?? '' };
}

export function savePolicy(next) {
  const { at, by } = actor();
  const prices = [...TIERS.flatMap((t) => PRICE_FIELDS.map((k) => next.prices?.[t]?.[k])), ...LICENSE_FIELDS.map((k) => next.licenses?.[k])];
  if (!prices.every(isPrice)) throw new GateError('PRICE_INVALID');
  if (!isDate(next.applies_from) || !Number.isInteger(next.family_min) || next.family_min < 2) throw new GateError('RELEASE_POLICY_INVALID');
  storage.setPref(POLICY_PREF, { ...normalizePolicy(next), updated_at: at, updated_by: by });
}

// ---------------------------------------------------------------------------
// Tier & harga
// ---------------------------------------------------------------------------
const CATEGORY_ALIAS = { sans: 'sans_serif' };
const guidelineCategory = (c) => CATEGORY_ALIAS[categoryKey(c)] ?? categoryKey(c);

/**
 * Status set satu laporan X-Ray: OK | MISSING | UNKNOWN | MANUAL. Laporan lama belum menyimpan
 * `tier_sets`, jadi hanya set yang bisa dibuktikan dari cakupan lamanya yang dinilai.
 */
function setStatus(id, summary) {
  if (!SET_DEFS[id]) return 'MANUAL';
  if (summary.tier_sets) return summary.tier_sets[id] === 'OK' ? 'OK' : 'MISSING';
  if (id === 'ascii_core' || id === 'punct_core') return summary.coverage?.status === 'PASS' ? 'OK' : 'MISSING';
  if (id === 'myfonts_minimum' && summary.foundry?.charset) return summary.foundry.charset.missing?.length ? 'MISSING' : 'OK';
  return 'UNKNOWN';
}

function tierOf(summary, rules) {
  const count = summary.metadata?.glyph_count ?? 0;
  let tier = null;
  for (const r of rules) {
    const status = r.required_sets.map((id) => [id, setStatus(id, summary)]);
    const missing = status.filter(([, s]) => s === 'MISSING').map(([id]) => id);
    const unknown = status.filter(([, s]) => s === 'UNKNOWN').map(([id]) => id);
    const short = Math.max(0, r.min_glyphs - count);
    if (short || missing.length || unknown.length) return { tier, count, next: { tier: r.tier, short, missing, unknown } };
    tier = r.tier;
  }
  return { tier, count, next: null };
}

/** Tier font = tier terendah di antara style-nya. `next` = yang menahan tier berikutnya. */
export function fontTier(font, { releases = [], rules = [] } = {}) {
  const none = (reason) => ({ tier: null, count: 0, next: null, reason });
  if (!rules.length) return none('NO_RULES');
  const own = rules.filter((r) => r.category === guidelineCategory(font.category)).sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier));
  if (!own.length) return none('NO_CATEGORY');
  const entries = latestSummaries(font, releases);
  if (!entries.length) return none('NO_XRAY');
  const lowest = entries.map((e) => tierOf(e.summary, own)).sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || a.count - b.count)[0];
  return { ...lowest, reason: lowest.tier ? null : 'BELOW_LITE' };
}

/** Aturan guidelines yang berlaku untuk satu font; tier belum diketahui → target utama jenisnya. */
export function guidelineRule(font, tier, rules) {
  const own = rules.filter((r) => r.category === guidelineCategory(font.category));
  return own.find((r) => r.tier === tier) ?? own.find((r) => r.is_default_target) ?? null;
}

/** Font lama (sebelum aturan berlaku). Tanpa tanggal buat = dianggap baru. */
export const isLegacyFont = (font, policy) => Boolean(font.created_at) && String(font.created_at).slice(0, 10) < policy.applies_from;

/** Harga yang berlaku: harga khusus font, atau harga tier. null = tier belum diketahui. */
export function fontPrices(font, tier, policy) {
  const base = policy.prices[isLegacyFont(font, policy) ? 'standard' : tier] ?? null;
  const own = isObj(font.pricing) ? font.pricing : null;
  if (!base) return null;
  const prices = pickPrices(PRICE_FIELDS, own, base);
  return { prices, custom: PRICE_FIELDS.filter((k) => isPrice(own?.[k]) && own[k] !== base?.[k]), family: (font.styles ?? []).length >= policy.family_min };
}

/** Simpan harga khusus. Hanya harga yang berbeda dari tier yang disimpan; `null` = ikuti tier lagi. */
export function saveFontPrices(fontId, prices) {
  const stamp = actor();
  if (prices && !PRICE_FIELDS.every((k) => isPrice(prices[k]))) throw new GateError('PRICE_INVALID');
  const ctx = workspace();
  const font = { ...storage.get('fonts', fontId), pricing: null };
  const base = fontPrices(font, fontTier(font, ctx).tier, ctx.policy)?.prices ?? {};
  const own = PRICE_FIELDS.filter((k) => prices && prices[k] !== base[k]);
  return storage.update('fonts', fontId, { pricing: own.length ? { ...Object.fromEntries(own.map((k) => [k, prices[k]])), ...stamp } : null });
}

// ---------------------------------------------------------------------------
// Gerbang
// ---------------------------------------------------------------------------
/** Izin rilis hanya berlaku untuk versi font saat izin dibuat. */
export function activeOverride(font) {
  const o = font.release_override;
  return isObj(o) && o.reason && (o.version ?? null) === (font.current_version ?? null) ? o : null;
}

function note(font, body) {
  storage.create('handover_notes', { font_id: font.id, type: 'NOTE', author: getSession()?.email ?? '', body, resolved: false, related_job_id: null });
}

/** `body` = teks catatan (sudah diterjemahkan) sebagai jejak di Shared Notes. */
export function allowRelease(fontId, reason, body) {
  const stamp = actor();
  const text = String(reason ?? '').trim();
  if (text.length < 5) throw new GateError('OVERRIDE_REASON');
  const font = storage.get('fonts', fontId);
  storage.update('fonts', fontId, { release_override: { reason: text, version: font.current_version ?? null, ...stamp } });
  note(font, body);
}

export function revokeRelease(fontId, body) {
  actor();
  note(storage.update('fonts', fontId, { release_override: null }), body);
}

const profilesOf = ({ fonts, releases, kits }) => new Map(fonts.map((f) => [f.id, buildProfile(f, { releases, kits })]));

/** `profiles` diisi saat menilai seluruh katalog agar profil pembanding tidak dibangun ulang per font. */
function openOverlap(font, { fonts, releases, kits, reviews, profiles }) {
  const profile = (f) => profiles?.get(f.id) ?? buildProfile(f, { releases, kits });
  const me = profile(font);
  return fonts.find((f) => {
    if (f.id === font.id) return false;
    if (!['OPEN', 'WATCH'].includes(reviewOf(reviews, pairKey(font.id, f.id)).status)) return false;
    return compareProfiles(me, profile(f)).risk === 'HIGH';
  });
}

const workspace = () => ({
  fonts: storage.list('fonts'),
  releases: storage.list('font_releases_and_xray'),
  kits: storage.list('marketing_kits'),
  notes: storage.list('handover_notes'),
  reviews: readReviews(),
  policy: readPolicy(),
  rules: readRules(),
});

/**
 * Nilai semua syarat rilis satu font. `channel` = kanal yang akan tayang (aset cover/specimen/
 * metadata dinilai per kanal); tanpa kanal hanya teks listing yang dinilai.
 */
export function releaseGate(font, channel = null, data = {}) {
  const ctx = { ...workspace(), ...data };
  const { policy } = ctx;
  const styles = font.styles ?? [];
  const tier = fontTier(font, ctx);
  const price = fontPrices(font, tier.tier, policy);
  const pass = styles.filter((s) => s.xray_status === 'PASS').length;
  const alerts = openQcAlerts(ctx.notes.filter((n) => n.font_id === font.id), [font]).length;
  const twin = openOverlap(font, ctx);
  const bundle = checklistProgress(font);
  const listing = readListing(ctx.kits.find((k) => k.font_id === font.id) ?? null);
  const { copy } = listingProgress(listing, []);
  const assets = channel ? ASSET_KINDS.filter((k) => assetStatus(listing, channel.id, k) === 'READY').length : ASSET_KINDS.length;

  const all = {
    qc: { ok: styles.length > 0 && pass === styles.length && !alerts, params: { pass, total: styles.length, alerts } },
    tier: { ok: TIERS.indexOf(tier.tier) >= TIERS.indexOf(policy.min_tier), params: {} },
    cannibal: { ok: !twin, params: { name: twin?.name ?? '' } },
    bundle: { ok: bundle.done === bundle.total, params: { done: bundle.done, total: bundle.total } },
    listing: { ok: copy.done === copy.total && assets === ASSET_KINDS.length, params: { done: copy.done, total: copy.total } },
    pricing: { ok: Boolean(price), params: {} },
  };
  const items = GATE_ITEMS.filter((id) => policy.checks[id]).map((id) => ({ id, ...all[id] }));
  const legacy = isLegacyFont(font, policy);
  const override = activeOverride(font);
  const failed = items.filter((i) => !i.ok);
  return { items, failed, legacy, override, tier, price, policy, open: legacy || Boolean(override) || !failed.length };
}

/** Status gerbang di dashboard → kunci i18n `gate.group_<id>`. */
export const GATE_GROUPS = ['open', 'held', 'allowed', 'legacy'];

/**
 * Ringkasan seluruh katalog untuk dashboard. `missing` = jumlah font per syarat yang belum lolos
 * (termasuk font lama); `unrated` = font yang hasil X-Ray-nya belum cukup untuk menentukan tier.
 */
export function releaseOverview(data = {}) {
  const base = { ...workspace(), ...data };
  const ctx = { ...base, profiles: profilesOf(base) };
  const groups = Object.fromEntries(GATE_GROUPS.map((k) => [k, 0]));
  const missing = Object.fromEntries(GATE_ITEMS.filter((k) => ctx.policy.checks[k]).map((k) => [k, 0]));
  const tiers = Object.fromEntries(TIERS.map((k) => [k, 0]));
  const held = [];
  let unrated = 0;
  for (const font of ctx.fonts) {
    const gate = releaseGate(font, null, ctx);
    const group = gate.legacy ? 'legacy' : gate.override ? 'allowed' : gate.open ? 'open' : 'held';
    groups[group] += 1;
    if (group === 'held') held.push({ font, failed: gate.failed.map((i) => i.id) });
    for (const i of gate.failed) missing[i.id] += 1;
    if (gate.tier.tier && !gate.tier.next?.unknown.length) tiers[gate.tier.tier] += 1;
    else unrated += 1;
  }
  held.sort((a, b) => a.failed.length - b.failed.length || a.font.name.localeCompare(b.font.name));
  return { groups, missing, tiers, unrated, held, policy: ctx.policy };
}

/** Lempar RELEASE_BLOCKED bila perubahan kanal ini menayangkan font yang belum lolos. */
export function assertChannelRelease(font, prev, next, data) {
  if (next.group !== 'MARKETPLACE') return;
  if (prev && prev.status === next.status && prev.group === next.group) return;
  const policy = data?.policy ?? readPolicy();
  if (next.status !== 'LIVE' && !(next.status === 'SCHEDULED' && policy.lock_scheduled)) return;
  const gate = releaseGate(font, next, data);
  if (!gate.open) throw new GateError('RELEASE_BLOCKED', { channel: next.name, n: gate.failed.length, items: gate.failed.map((i) => i.id) });
}
