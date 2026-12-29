/**
 * readinessService — Foundry Readiness & Command Overview (lintas modul).
 *
 * Murni turunan data, tidak menulis apa pun: menggabungkan sinyal dari modul
 * yang sudah ada (X-Ray/QC, Glyph Coverage Matrix, Release Bundle Checklist,
 * Listing Vault, Internal Cannibalization Check, Trend Radar, Royalty Ledger,
 * jadwal) menjadi satu skor kesiapan rilis per font, status ringkas, dan daftar
 * blocker / langkah berikutnya yang terurut prioritas.
 *
 * Setiap langkah membawa `to` = argumen navigate(mod, fontId, view) sehingga UI
 * bisa membuka modul terkait dengan font yang sama langsung terpilih.
 */
import { familyQcStatus, scheduleHealth } from '../utils/schedule.js';
import { analyzeFont } from './coverageService.js';
import { checklistProgress, listingProgress, readListing } from './releaseKitService.js';
import { findOverlaps, reviewOf } from './cannibalService.js';
import { analyzeTrends } from './trendService.js';
import { readLedger, licenseValidity, todayIso } from './ledgerService.js';
import { openQcAlerts } from './qcAlerts.js';
import { SEVERITY, STEP_CODES } from './foundryDefs.js';

export * from './foundryDefs.js';

/** Bobot skor (total 100). Trend & ledger informatif — tidak memengaruhi skor. */
const WEIGHTS = { qc: 25, coverage: 20, bundle: 25, listing: 20, cannibal: 10 };
const READY_MIN_SCORE = 85;
const OPEN_REVIEWS = ['OPEN', 'WATCH'];
const RISK_RANK = { HIGH: 3, MEDIUM: 2, LOW: 1 };

const step = (code, severity, to, params = {}) => ({ code, severity, to, params });

/** Index pasangan kanibalisasi yang masih terbuka per font: { [fontId]: { risk, n, top } }. */
function cannibalIndex(pairs, reviews) {
  const out = {};
  for (const p of pairs) {
    if (!OPEN_REVIEWS.includes(reviewOf(reviews, p.key).status)) continue;
    for (const [self, other] of [
      [p.a, p.b],
      [p.b, p.a],
    ]) {
      const cur = out[self.id] ?? { risk: null, n: 0, top: null };
      cur.n += 1;
      if (!cur.risk || RISK_RANK[p.risk] > RISK_RANK[cur.risk]) {
        cur.risk = p.risk;
        cur.top = { name: other.name, score: p.score };
      }
      out[self.id] = cur;
    }
  }
  return out;
}

/** Index kecocokan Trend Radar per font: { [fontId]: [{ trend, score }] }. */
function trendIndex(trendRows) {
  const out = {};
  for (const row of trendRows) {
    for (const m of row.matches) {
      (out[m.font.id] ??= []).push({ trend: row.trend, score: m.score });
    }
  }
  for (const list of Object.values(out)) list.sort((a, b) => b.score - a.score);
  return out;
}

/** Ringkasan ledger satu font (per mata uang dominan font itu). */
function ledgerSummary(font, today) {
  const { royalties, licenses } = readLedger(font);
  const count = {};
  for (const r of [...royalties, ...licenses]) count[r.currency] = (count[r.currency] ?? 0) + 1;
  const currency = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const inCur = royalties.filter((r) => r.currency === currency);
  const validity = licenses.map((l) => licenseValidity(l, today).state);
  return {
    currency,
    royalties: royalties.length,
    licenses: licenses.length,
    total: inCur.reduce((a, r) => a + (r.amount ?? 0), 0),
    outstanding: inCur.filter((r) => r.status !== 'PAID').reduce((a, r) => a + (r.amount ?? 0), 0),
    pendingReports: royalties.filter((r) => r.status === 'PENDING' || r.status === 'DISPUTED').length,
    expiring: validity.filter((s) => s === 'EXPIRING').length,
    invoiceOverdue: licenses.filter((l) => l.invoice_status === 'OVERDUE').length,
    handoverPending: licenses.filter((l) => l.handover_status === 'PENDING' && licenseValidity(l, today).state !== 'EXPIRED').length,
  };
}

/** Nilai 0–1 per komponen skor. */
function qcPart(qc) {
  if (qc.alerts || qc.fail) return 0;
  if (!qc.total) return 0;
  return qc.pass / qc.total;
}

/**
 * Analisis satu font. `ctx` berisi index lintas font yang dihitung sekali
 * oleh analyzeReadiness (cannibal, trends) + data mentah.
 */
function analyzeOne(font, ctx) {
  const { releases, kits, notes, cannibal, trends, today } = ctx;
  const styles = font.styles ?? [];
  const id = font.id;

  // --- QC / X-Ray
  const familyQc = familyQcStatus(font, releases);
  const qc = {
    total: styles.length,
    pass: styles.filter((s) => s.xray_status === 'PASS').length,
    fail: styles.filter((s) => s.xray_status === 'FAIL').length,
    alerts: openQcAlerts(notes.filter((n) => n.font_id === id), [font]).length,
    family: familyQc,
  };
  // Font lama tanpa style: pakai status release terakhir sebagai satu unit.
  if (!qc.total && familyQc) {
    qc.total = 1;
    qc.pass = familyQc === 'PASS' ? 1 : 0;
    qc.fail = familyQc === 'FAIL' ? 1 : 0;
  }

  // --- Modul lain
  const coverage = analyzeFont(font, releases);
  const bundle = checklistProgress(font);
  const kit = kits.find((k) => k.font_id === id) ?? null;
  const listing = listingProgress(readListing(kit), font.channels ?? []);
  const can = cannibal[id] ?? { risk: null, n: 0, top: null };
  const trendMatches = trends[id] ?? [];
  const ledger = ledgerSummary(font, today);
  const schedule = scheduleHealth(font, releases, today);

  // --- Skor
  const parts = {
    qc: qcPart(qc),
    coverage: coverage.pct == null ? 0 : coverage.pct / 100,
    bundle: bundle.pct / 100,
    listing: listing.pct / 100,
    cannibal: can.risk === 'HIGH' ? 0 : can.risk === 'MEDIUM' ? 0.6 : 1,
  };
  const score = Math.round(Object.entries(WEIGHTS).reduce((a, [k, w]) => a + parts[k] * w, 0));

  // --- Langkah berikutnya (urut keparahan, lalu urutan STEP_CODES)
  const steps = [];
  if (qc.alerts) steps.push(step('QC_ALERTS', 'critical', ['notes'], { n: qc.alerts }));
  if (qc.fail) steps.push(step('QC_FAIL', 'critical', ['catalog', id, 'glyphs'], { n: qc.fail }));
  if (font.stage_status === 'NEEDS_FIX') steps.push(step('NEEDS_FIX', 'critical', ['catalog', id, 'details']));
  if (!styles.length && !familyQc) steps.push(step('NO_STYLES', 'high', ['catalog', id, 'styles']));
  else if (qc.pass + qc.fail < qc.total) steps.push(step('QC_PENDING', 'medium', ['catalog', id, 'glyphs'], { n: qc.total - qc.pass - qc.fail }));
  if (schedule.health === 'OVERDUE') steps.push(step('SCHEDULE_OVERDUE', 'high', ['catalog', id, 'schedule'], { days: -schedule.days_to_launch }));
  if (schedule.health === 'AT_RISK') steps.push(step('SCHEDULE_AT_RISK', 'medium', ['catalog', id, 'schedule'], { days: schedule.days_to_launch }));
  if (coverage.readiness === 'CRITICAL') steps.push(step('COVERAGE_CRITICAL', 'high', ['coverage', id], { pct: coverage.pct }));
  else if (coverage.openHigh) steps.push(step('COVERAGE_GLYPHS', 'medium', ['coverage', id], { n: coverage.openHigh }));
  if (coverage.readiness === 'NO_DATA' && styles.length) steps.push(step('COVERAGE_NO_DATA', 'medium', ['coverage', id]));
  if (can.risk === 'HIGH') steps.push(step('CANNIBAL_HIGH', 'high', ['cannibal', id], { name: can.top?.name ?? '—', score: can.top?.score ?? 0 }));
  else if (can.risk === 'MEDIUM') steps.push(step('CANNIBAL_MEDIUM', 'low', ['cannibal', id], { name: can.top?.name ?? '—', score: can.top?.score ?? 0 }));
  if (bundle.done < bundle.total) steps.push(step('BUNDLE_INCOMPLETE', 'medium', ['bundle', id], { done: bundle.done, total: bundle.total }));
  else if (bundle.state !== 'RELEASE_READY') steps.push(step('BUNDLE_CONFIRM', 'low', ['bundle', id]));
  if (listing.pct < 100) steps.push(step('LISTING_INCOMPLETE', 'medium', ['listing', id], { pct: listing.pct }));
  const noLink = (font.channels ?? []).filter((c) => c.status === 'LIVE' && !c.url).length;
  if (noLink) steps.push(step('LINK_MISSING', 'low', ['catalog', id, 'schedule'], { n: noLink }));
  if (ledger.invoiceOverdue) steps.push(step('INVOICE_OVERDUE', 'medium', ['ledger', id, 'licenses'], { n: ledger.invoiceOverdue }));
  if (ledger.expiring) steps.push(step('LICENSE_EXPIRING', 'low', ['ledger', id, 'licenses'], { n: ledger.expiring }));
  if (ledger.handoverPending) steps.push(step('HANDOVER_PENDING', 'low', ['ledger', id, 'licenses'], { n: ledger.handoverPending }));
  if (ledger.pendingReports) steps.push(step('ROYALTY_PENDING', 'low', ['ledger', id, 'royalties'], { n: ledger.pendingReports }));
  steps.sort((a, b) => SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity) || STEP_CODES.indexOf(a.code) - STEP_CODES.indexOf(b.code));

  const blocking = steps.filter((s) => s.severity === 'critical' || s.severity === 'high');
  const status = blocking.length ? 'ATTENTION' : score >= READY_MIN_SCORE && bundle.done === bundle.total ? 'READY' : 'IN_PRODUCTION';

  // --- Sinyal per modul (tone: ok | warn | bad | none)
  const tone = (ok, bad, warn) => (bad ? 'bad' : ok ? 'ok' : warn ? 'warn' : 'none');
  const signals = {
    qc: {
      tone: tone(qc.total > 0 && qc.pass === qc.total && !qc.alerts, qc.fail > 0 || qc.alerts > 0, qc.total > 0),
      value: qc.total ? `${qc.pass}/${qc.total}` : '—',
      to: qc.alerts ? ['notes'] : ['catalog', id, 'glyphs'],
    },
    coverage: {
      tone: coverage.readiness === 'READY' ? 'ok' : coverage.readiness === 'CRITICAL' ? 'bad' : coverage.readiness === 'GAPS' ? 'warn' : 'none',
      value: coverage.pct == null ? '—' : `${coverage.pct}%`,
      to: ['coverage', id],
    },
    bundle: {
      tone: bundle.done === bundle.total ? 'ok' : bundle.done > 0 ? 'warn' : 'none',
      value: `${bundle.done}/${bundle.total}`,
      to: ['bundle', id],
    },
    listing: {
      tone: listing.pct === 100 ? 'ok' : listing.pct > 0 ? 'warn' : 'none',
      value: `${listing.pct}%`,
      to: ['listing', id],
    },
    cannibal: {
      tone: can.risk === 'HIGH' ? 'bad' : can.risk === 'MEDIUM' ? 'warn' : 'ok',
      value: can.n ? String(can.n) : '0',
      to: ['cannibal', id],
    },
    trends: {
      tone: trendMatches.length ? 'ok' : 'none',
      value: String(trendMatches.length),
      to: ['trends'],
    },
    ledger: {
      tone: ledger.invoiceOverdue || ledger.expiring ? 'warn' : ledger.royalties || ledger.licenses ? 'ok' : 'none',
      value: String(ledger.royalties + ledger.licenses),
      to: ['ledger', id],
    },
  };

  return {
    font,
    score,
    status,
    steps,
    blocking: blocking.length,
    signals,
    detail: { qc, coverage: { pct: coverage.pct, readiness: coverage.readiness, openHigh: coverage.openHigh }, bundle, listing, cannibal: can, trends: trendMatches, ledger, schedule },
  };
}

/**
 * Kesiapan seluruh katalog.
 * @param {{ fonts, releases, kits, notes, trends, reviews, today? }} data
 */
export function analyzeReadiness({ fonts = [], releases = [], kits = [], notes = [], trends = [], reviews = {}, today = todayIso() } = {}) {
  const pairs = fonts.length > 1 ? findOverlaps(fonts, { releases, kits }) : [];
  const ctx = {
    releases,
    kits,
    notes,
    today,
    cannibal: cannibalIndex(pairs, reviews),
    trends: trendIndex(trends.length ? analyzeTrends(trends, fonts, kits) : []),
  };
  return fonts.map((f) => analyzeOne(f, ctx));
}

/** Urutkan baris kesiapan. */
export function sortReadiness(rows, sort = 'priority') {
  const statusRank = { ATTENTION: 0, IN_PRODUCTION: 1, READY: 2 };
  const code = (r) => String(r.font.tracking_code ?? '');
  return [...rows].sort((a, b) => {
    if (sort === 'score_desc') return b.score - a.score || code(a).localeCompare(code(b));
    if (sort === 'score_asc') return a.score - b.score || code(a).localeCompare(code(b));
    if (sort === 'code') return code(a).localeCompare(code(b));
    return statusRank[a.status] - statusRank[b.status] || b.blocking - a.blocking || a.score - b.score || code(a).localeCompare(code(b));
  });
}
