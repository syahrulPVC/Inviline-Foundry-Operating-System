/**
 * ledgerService — Licensing & Royalty Ledger (board Marketing & Distribusi).
 *
 * Tidak menambah entitas: dicatat di field `ledger` pada record `fonts`
 * (ikut Export/Import backup JSON, terhapus bersama font). Ekspor/impor ledger
 * sendiri memakai berkas JSON terpisah (`kind: 'royalty-ledger'`) yang divalidasi
 * & disaring ketat sebelum digabung (upsert per id) — tidak memakai importBackup.
 *
 *   ledger = { royalties: Royalty[], licenses: License[] }
 *   Royalty = { id, period 'YYYY-MM', channel, units, amount, currency, status, note, created_at, updated_at }
 *   License = { id, client, type, scopes[], fee, currency, start_date, end_date|null,
 *               invoice_status, handover_status, contract_ref, note, created_at, updated_at }
 */
import storage from './storageService.js';

import { CURRENCIES, ROYALTY_STATUS, LICENSE_TYPES, LICENSE_SCOPES, INVOICE_STATUS, HANDOVER_STATUS } from './ledgerDefs.js';

export * from './ledgerDefs.js';
export const EXPIRING_DAYS = 30;
export const LEDGER_KIND = 'royalty-ledger';
export const LEDGER_FILE_LIMIT = 5 * 1024 * 1024;

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
};
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
const validDate = (v) => (typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(new Date(`${v}T00:00:00`).getTime()) ? v : null);
const newEntryId = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const safeId = (v, p) => (typeof v === 'string' && /^[A-Za-z0-9_-]{3,64}$/.test(v) ? v : newEntryId(p));

/** Rapikan satu entri royalti; null bila tidak valid. */
export function sanitizeRoyalty(r) {
  if (!r || typeof r !== 'object') return null;
  const period = typeof r.period === 'string' && PERIOD_RE.test(r.period) ? r.period : null;
  const channel = str(r.channel, 80);
  if (!period || !channel) return null;
  return {
    id: safeId(r.id, 'roy'),
    period,
    channel,
    units: Math.round(num(r.units)),
    amount: num(r.amount),
    currency: oneOf(r.currency, CURRENCIES, 'USD'),
    status: oneOf(r.status, ROYALTY_STATUS, 'PENDING'),
    note: str(r.note, 500),
    created_at: typeof r.created_at === 'string' ? r.created_at : new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

/** Rapikan satu lisensi khusus; null bila tidak valid. */
export function sanitizeLicense(l) {
  if (!l || typeof l !== 'object') return null;
  const client = str(l.client, 120);
  if (!client) return null;
  const start = validDate(l.start_date);
  let end = validDate(l.end_date);
  if (start && end && end < start) end = null;
  return {
    id: safeId(l.id, 'lic'),
    client,
    type: oneOf(l.type, LICENSE_TYPES, 'CUSTOM'),
    scopes: Array.isArray(l.scopes) ? [...new Set(l.scopes.filter((s) => LICENSE_SCOPES.includes(s)))] : [],
    fee: num(l.fee),
    currency: oneOf(l.currency, CURRENCIES, 'USD'),
    start_date: start,
    end_date: end,
    invoice_status: oneOf(l.invoice_status, INVOICE_STATUS, 'NOT_INVOICED'),
    handover_status: oneOf(l.handover_status, HANDOVER_STATUS, 'PENDING'),
    contract_ref: str(l.contract_ref, 80),
    note: str(l.note, 1000),
    created_at: typeof l.created_at === 'string' ? l.created_at : new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

export function readLedger(font) {
  const l = font?.ledger ?? {};
  return {
    royalties: Array.isArray(l.royalties) ? l.royalties.filter((r) => r && r.id) : [],
    licenses: Array.isArray(l.licenses) ? l.licenses.filter((r) => r && r.id) : [],
  };
}

function patchLedger(fontId, fn) {
  const font = storage.get('fonts', fontId);
  if (!font) return null;
  return storage.update('fonts', fontId, { ledger: fn(readLedger(font)) });
}

function upsert(list, entry) {
  const i = list.findIndex((x) => x.id === entry.id);
  if (i < 0) return [...list, entry];
  const next = list.slice();
  next[i] = { ...entry, created_at: list[i].created_at ?? entry.created_at };
  return next;
}

/**
 * Simpan royalti. Bila font berubah saat edit, entri dipindah dari font lama.
 * Melempar error ber-`code` bila tidak valid (ditampilkan lewat i18n `ledger.err_*`).
 */
export function saveRoyalty(fontId, input, prevFontId = null) {
  const entry = sanitizeRoyalty(input);
  if (!entry) throw Object.assign(new Error('Royalty invalid'), { code: 'ROYALTY_INVALID' });
  if (prevFontId && prevFontId !== fontId) patchLedger(prevFontId, (l) => ({ ...l, royalties: l.royalties.filter((r) => r.id !== entry.id) }));
  patchLedger(fontId, (l) => ({ ...l, royalties: upsert(l.royalties, entry) }));
  return entry;
}

export function saveLicense(fontId, input, prevFontId = null) {
  const entry = sanitizeLicense(input);
  if (!entry) throw Object.assign(new Error('License invalid'), { code: 'LICENSE_INVALID' });
  if (prevFontId && prevFontId !== fontId) patchLedger(prevFontId, (l) => ({ ...l, licenses: l.licenses.filter((r) => r.id !== entry.id) }));
  patchLedger(fontId, (l) => ({ ...l, licenses: upsert(l.licenses, entry) }));
  return entry;
}

export function removeRoyalty(fontId, id) {
  return patchLedger(fontId, (l) => ({ ...l, royalties: l.royalties.filter((r) => r.id !== id) }));
}

export function removeLicense(fontId, id) {
  return patchLedger(fontId, (l) => ({ ...l, licenses: l.licenses.filter((r) => r.id !== id) }));
}

export function setRoyaltyStatus(fontId, id, status) {
  if (!ROYALTY_STATUS.includes(status)) return null;
  return patchLedger(fontId, (l) => ({ ...l, royalties: l.royalties.map((r) => (r.id === id ? { ...r, status, updated_at: new Date().toISOString() } : r)) }));
}

// ---------------------------------------------------------------------------
// Turunan & metrik
// ---------------------------------------------------------------------------
export function todayIso(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function currentPeriod(d = new Date()) {
  return todayIso(d).slice(0, 7);
}

function daysBetween(a, b) {
  return Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86400000);
}

/** Masa berlaku lisensi relatif terhadap hari ini. */
export function licenseValidity(lic, today = todayIso()) {
  if (lic.start_date && lic.start_date > today) return { state: 'UPCOMING', days: daysBetween(today, lic.start_date) };
  if (!lic.end_date) return { state: 'PERPETUAL', days: null };
  const days = daysBetween(today, lic.end_date);
  if (days < 0) return { state: 'EXPIRED', days };
  if (days <= EXPIRING_DAYS) return { state: 'EXPIRING', days };
  return { state: 'ACTIVE', days };
}

/** Semua entri ledger lintas font, dengan konteks font. */
export function flattenLedger(fonts) {
  const royalties = [];
  const licenses = [];
  for (const f of fonts) {
    const l = readLedger(f);
    for (const r of l.royalties) royalties.push({ ...r, font_id: f.id, font: f });
    for (const x of l.licenses) licenses.push({ ...x, font_id: f.id, font: f });
  }
  royalties.sort((a, b) => b.period.localeCompare(a.period) || a.font.tracking_code.localeCompare(b.font.tracking_code));
  licenses.sort((a, b) => (a.end_date ?? '9999').localeCompare(b.end_date ?? '9999'));
  return { royalties, licenses };
}

/** Jumlah per mata uang (tidak dikonversi). */
function sumBy(rows, amountKey) {
  const out = {};
  for (const r of rows) out[r.currency] = (out[r.currency] ?? 0) + (r[amountKey] ?? 0);
  return out;
}

/** Mata uang dominan (paling sering dipakai) sebagai acuan ringkasan. */
export function primaryCurrency(royalties, licenses) {
  const count = {};
  for (const r of [...royalties, ...licenses]) count[r.currency] = (count[r.currency] ?? 0) + 1;
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'USD';
}

export function ledgerMetrics(royalties, licenses, currency, today = todayIso()) {
  const inCur = royalties.filter((r) => r.currency === currency);
  const licCur = licenses.filter((l) => l.currency === currency);
  const sum = (rows, k = 'amount') => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
  const validity = licenses.map((l) => licenseValidity(l, today).state);
  const byKey = (rows, key) => {
    const m = new Map();
    for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + r.amount);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const periods = [...new Set(inCur.map((r) => r.period))].sort().slice(-6);
  return {
    currency,
    royaltyTotal: sum(inCur),
    royaltyPaid: sum(inCur.filter((r) => r.status === 'PAID')),
    royaltyOutstanding: sum(inCur.filter((r) => r.status !== 'PAID')),
    units: inCur.reduce((a, r) => a + (r.units ?? 0), 0),
    licenseFees: sum(licCur, 'fee'),
    licenseUnpaid: sum(licCur.filter((l) => l.invoice_status !== 'PAID'), 'fee'),
    otherCurrencies: Object.keys({ ...sumBy(royalties, 'amount'), ...sumBy(licenses, 'fee') }).filter((c) => c !== currency),
    activeLicenses: validity.filter((s) => ['ACTIVE', 'EXPIRING', 'PERPETUAL'].includes(s)).length,
    expiring: validity.filter((s) => s === 'EXPIRING').length,
    awaitingInvoice: licenses.filter((l) => l.invoice_status === 'NOT_INVOICED' || l.invoice_status === 'OVERDUE').length,
    awaitingHandover: licenses.filter((l) => l.handover_status === 'PENDING').length,
    pendingReports: royalties.filter((r) => r.status === 'PENDING' || r.status === 'DISPUTED').length,
    byChannel: byKey(inCur, (r) => r.channel).slice(0, 6),
    byFont: byKey(inCur, (r) => r.font_id).slice(0, 6),
    byPeriod: periods.map((p) => [p, sum(inCur.filter((r) => r.period === p))]),
  };
}

// ---------------------------------------------------------------------------
// Ekspor / impor JSON ledger
// ---------------------------------------------------------------------------
export function exportLedger(fonts) {
  return {
    app: 'inviline-foundry-os',
    kind: LEDGER_KIND,
    version: 1,
    exported_at: new Date().toISOString(),
    fonts: fonts
      .map((f) => ({ font_id: f.id, tracking_code: f.tracking_code, name: f.name, ...readLedger(f) }))
      .filter((x) => x.royalties.length || x.licenses.length),
  };
}

export function downloadLedger(fonts) {
  const data = exportLedger(fonts);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `inviline-ledger-${data.exported_at.slice(0, 19).replace(/[:T]/g, '-')}.json`;
  a.click();
  URL.revokeObjectURL(url);
  return data;
}

/**
 * Validasi berkas ledger tanpa menulis apa pun. Font dicocokkan lewat id,
 * lalu tracking code. Mengembalikan rencana impor + hitungan untuk konfirmasi.
 */
export function planLedgerImport(text, fonts) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw Object.assign(new Error('JSON invalid'), { code: 'IMPORT_JSON' });
  }
  if (!parsed || parsed.app !== 'inviline-foundry-os' || parsed.kind !== LEDGER_KIND || !Array.isArray(parsed.fonts)) {
    throw Object.assign(new Error('Not a ledger file'), { code: 'IMPORT_KIND' });
  }
  if (Number(parsed.version) > 1) throw Object.assign(new Error('Newer ledger'), { code: 'IMPORT_VERSION' });
  const plan = new Map(); // fontId → { royalties, licenses }
  let royalties = 0;
  let licenses = 0;
  let skippedFonts = 0;
  let invalid = 0;
  for (const block of parsed.fonts.slice(0, 2000)) {
    const font =
      fonts.find((f) => typeof block?.font_id === 'string' && f.id === block.font_id) ??
      fonts.find((f) => typeof block?.tracking_code === 'string' && f.tracking_code === block.tracking_code) ??
      null;
    if (!font) {
      skippedFonts += 1;
      continue;
    }
    const cur = plan.get(font.id) ?? { royalties: [], licenses: [] };
    for (const r of Array.isArray(block.royalties) ? block.royalties.slice(0, 5000) : []) {
      const clean = sanitizeRoyalty(r);
      if (clean) {
        cur.royalties.push(clean);
        royalties += 1;
      } else invalid += 1;
    }
    for (const l of Array.isArray(block.licenses) ? block.licenses.slice(0, 2000) : []) {
      const clean = sanitizeLicense(l);
      if (clean) {
        cur.licenses.push(clean);
        licenses += 1;
      } else invalid += 1;
    }
    plan.set(font.id, cur);
  }
  return { plan, royalties, licenses, skippedFonts, invalid, fonts: plan.size };
}

/** Terapkan rencana impor: gabung per id (entri dengan id sama ditimpa). */
export function applyLedgerImport({ plan }) {
  for (const [fontId, incoming] of plan) {
    patchLedger(fontId, (l) => ({
      royalties: incoming.royalties.reduce(upsert, l.royalties),
      licenses: incoming.licenses.reduce(upsert, l.licenses),
    }));
  }
}
