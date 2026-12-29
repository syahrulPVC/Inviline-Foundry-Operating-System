/**
 * marketService — penyimpanan & evaluasi data analitik kanal (entitas `market_metrics_monthly`).
 *
 * Satu record = satu bulan × kanal × produk × jenis data × mata uang. Asal angkanya dicatat di
 * `parts` (per file impor), sehingga file yang sama tidak terhitung dua kali dan satu impor bisa
 * dihapus lagi tanpa merusak data dari file lain.
 */
import { CHANNEL_PRESETS } from '../data/channelPresets.js';
import { hashText, KIND_METRICS, normText } from './marketCsv.js';
import storage from './storageService.js';

export const MARKET_ENTITY = 'market_metrics_monthly';
const MAPPING_PREF = 'market_mapping';
const MAPPING_VERSION = 3;
const ALL_METRICS = Object.values(KIND_METRICS).flat();
/** Bila data bulan yang sama sudah ada → kunci i18n `mkt.mode_<id>`. */
export const IMPORT_MODES = ['replace', 'add'];
/** Hasil evaluasi font → kunci i18n `mkt.verdict_<id>` & `mkt.verdict_<id>_hint`. */
export const VERDICTS = ['LOW_CONVERSION', 'STRONG', 'FREE_ONLY'];
const MIN_VIEWS = 100;
const MIN_FREE = 20;

const sum = (rows, k) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
const round = (n) => Math.round(n * 100) / 100;

/** Pilihan kanal: preset + kanal marketplace buatan sendiri yang dipakai di font. */
export function channelOptions(fonts = []) {
  const own = new Set(fonts.flatMap((f) => (f.channels ?? []).filter((c) => !c.preset_key && c.name).map((c) => c.name)));
  return [...CHANNEL_PRESETS.map((p) => ({ key: p.key, name: p.name })), ...[...own].sort().map((name) => ({ key: name, name }))];
}
export const channelName = (key) => CHANNEL_PRESETS.find((p) => p.key === key)?.name ?? key;

export function formatMoney(amount, currency, locale) {
  const digits = Math.abs(amount) >= 1000 || Number.isInteger(amount) ? 0 : 2;
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount ?? 0);
  } catch {
    return `${currency} ${(amount ?? 0).toFixed(2)}`;
  }
}

// ---------------------------------------------------------------------------
// Pencocokan nama produk → font
// ---------------------------------------------------------------------------
const squash = (s) => normText(s).replace(/ /g, '');
const GENERIC = new Set(['font', 'fonts', 'sans', 'serif', 'script', 'display', 'regular', 'modern', 'classic', 'vintage', 'retro', 'bold', 'handwritten', 'signature', 'elegant', 'playful', 'typeface', 'family', 'bundle', 'product', 'collection']);

/** Indeks nama font; nama yang dipakai dua font dianggap tidak pasti. */
export function fontIndex(fonts, metrics = []) {
  const names = new Map();
  const add = (name, font) => {
    const k = squash(name);
    if (k) names.set(k, names.has(k) && names.get(k)?.id !== font.id ? null : font);
  };
  for (const f of fonts) for (const n of new Set([f.name, f.family_name].filter(Boolean).map(squash))) add(n, f);
  const codes = new Map(fonts.map((f) => [squash(f.tracking_code), f]));
  for (const f of fonts) for (const c of f.channels ?? []) if (c.sku) codes.set(squash(c.sku), f);
  const byId = new Map(fonts.map((f) => [f.id, f]));
  // Pasangan yang pernah dipilih user/terbaca sebelumnya berlaku juga untuk file berikutnya.
  const known = new Map();
  for (const r of metrics) if (r.product && byId.has(r.font_id)) known.set(normText(r.product), byId.get(r.font_id));
  return { names, codes, known };
}

export function matchFont(product, sku, index) {
  const text = normText(product);
  if (index.known.has(text)) return index.known.get(text);
  if (sku && index.codes.get(squash(sku))) return index.codes.get(squash(sku));
  if (!text) return null;
  const exact = index.names.get(squash(text));
  if (exact) return exact;
  // "Cuppy Funny - Playful Display Font" / "/fonts/cuppy-funny": nama font terpanjang yang utuh di judul.
  const words = text.split(' ');
  const hits = [];
  for (let i = 0; i < words.length; i += 1) {
    for (let j = i + 1; j <= Math.min(words.length, i + 6); j += 1) {
      const run = words.slice(i, j).join('');
      const font = index.names.get(run);
      if (!font || GENERIC.has(run) || (i > 0 && j === i + 1 && run.length < 5)) continue;
      hits.push({ font, i, j, size: run.length });
    }
  }
  // Nama pendek yang menjadi bagian nama lebih panjang diabaikan; sisa lebih dari satu font = paket/bundle.
  const top = hits.filter((h) => !hits.some((o) => o !== h && o.i <= h.i && o.j >= h.j && o.size > h.size));
  return new Set(top.map((h) => h.font.id)).size === 1 ? top[0].font : null;
}

// ---------------------------------------------------------------------------
// Impor
// ---------------------------------------------------------------------------
const recordId = (g, channel) => `mm_${hashText(JSON.stringify([channel, g.month, g.kind, g.currency ?? '', normText(g.product)]))}`;

/** Hitung ulang total record dari bagian-bagiannya. */
function withParts(record, parts) {
  const totals = {};
  for (const k of KIND_METRICS[record.kind]) {
    const own = Object.values(parts).filter((p) => p.m[k] != null);
    totals[k] = own.length ? round(own.reduce((a, p) => a + p.m[k], 0)) : null;
  }
  const licenses = {};
  for (const p of Object.values(parts)) {
    for (const [name, v] of Object.entries(p.l ?? {})) {
      const l = (licenses[name] ??= { sales: 0, revenue: 0 });
      l.sales += v.sales;
      l.revenue = round(l.revenue + v.revenue);
    }
  }
  const last = Object.values(parts).sort((a, b) => a.at.localeCompare(b.at)).pop();
  return { ...record, ...totals, licenses: Object.keys(licenses).length ? licenses : null, parts, source_file: last?.file ?? null };
}

/**
 * Siapkan impor tanpa menulis. `links` = { namaProdukTernormalisasi: fontId | '' } pilihan user.
 * `conflicts` = jumlah record bulan yang sama dari file LAIN.
 */
export function planMarketImport(groups, { channel, hash, links = {} }, { fonts = storage.list('fonts'), metrics = storage.list(MARKET_ENTITY) } = {}) {
  const index = fontIndex(fonts, metrics);
  const byFont = new Map(fonts.map((f) => [f.id, f]));
  const byId = new Map(metrics.map((r) => [r.id, r]));
  const noFont = new Set(metrics.filter((r) => r.no_font).map((r) => normText(r.product)));
  const items = groups.map((g) => {
    const key = normText(g.product);
    const no_font = key in links ? links[key] === '' : noFont.has(key);
    const font = no_font ? null : key in links ? byFont.get(links[key]) ?? null : matchFont(g.product, g.sku, index);
    return { ...g, id: recordId(g, channel), font, no_font };
  });
  const products = new Map();
  for (const i of items) if (i.product) products.set(normText(i.product), { product: i.product, font: i.font });
  const others = items.filter((i) => Object.keys(byId.get(i.id)?.parts ?? {}).some((h) => h !== hash));
  const totals = Object.fromEntries(ALL_METRICS.map((k) => [k, round(items.reduce((a, i) => a + (i.metrics[k] ?? 0), 0))]));
  const revenue = {};
  for (const i of items) if (i.metrics.revenue) revenue[i.currency] = round((revenue[i.currency] ?? 0) + i.metrics.revenue);
  return {
    items,
    totals,
    revenue,
    months: [...new Set(items.map((i) => i.month))].sort(),
    products: [...products.entries()].map(([key, v]) => ({ key, ...v })).sort((a, b) => a.product.localeCompare(b.product)),
    conflicts: others.length,
    repeated: metrics.some((r) => r.parts?.[hash]),
  };
}

/** Tulis hasil `planMarketImport`. File yang sama selalu menimpa bagiannya sendiri. */
export function applyMarketImport(plan, { channel, hash, file, mode = 'replace' }) {
  const at = new Date().toISOString();
  const rows = new Map();
  for (const r of storage.list(MARKET_ENTITY)) {
    // Unggah ulang file yang sama (mis. setelah kolom dibetulkan): bagian lamanya diganti seluruhnya.
    if (!r.parts?.[hash]) rows.set(r.id, r);
    else {
      const { [hash]: _, ...rest } = r.parts;
      if (Object.keys(rest).length) rows.set(r.id, { ...withParts(r, rest), updated_at: at });
    }
  }
  for (const i of plan.items) {
    const prev = rows.get(i.id);
    const parts = { ...(mode === 'add' ? prev?.parts : null), [hash]: { file, at, m: i.metrics, ...(i.licenses ? { l: i.licenses } : null) } };
    const base = { id: i.id, created_at: prev?.created_at ?? at, updated_at: at, month: i.month, marketplace: channel, kind: i.kind, currency: i.currency, product: i.product, no_font: i.no_font || null, font_id: i.font?.id ?? null, tracking_code: i.font?.tracking_code ?? null };
    rows.set(i.id, withParts(base, parts));
  }
  storage.replaceAll(MARKET_ENTITY, [...rows.values()]);
  return plan.items.length;
}

/** Riwayat file yang angkanya masih dipakai, terbaru dulu. */
export function listImports(metrics) {
  const out = new Map();
  for (const r of metrics) {
    for (const [hash, p] of Object.entries(r.parts ?? {})) {
      const x = out.get(hash) ?? { hash, file: p.file, at: p.at, channel: r.marketplace, kinds: new Set(), months: new Set(), rows: 0 };
      x.kinds.add(r.kind);
      x.months.add(r.month);
      x.rows += 1;
      out.set(hash, x);
    }
  }
  return [...out.values()].map((x) => ({ ...x, kinds: Object.keys(KIND_METRICS).filter((k) => x.kinds.has(k)), months: [...x.months].sort() })).sort((a, b) => b.at.localeCompare(a.at));
}

export function removeImport(hash) {
  const at = new Date().toISOString();
  storage.replaceAll(
    MARKET_ENTITY,
    storage.list(MARKET_ENTITY).flatMap((r) => {
      if (!r.parts?.[hash]) return [r];
      const { [hash]: _, ...rest } = r.parts;
      return Object.keys(rest).length ? [{ ...withParts(r, rest), updated_at: at }] : [];
    }),
  );
}

/** Hubungkan semua data satu produk ke font (`null` = lepas). */
export function linkProduct(product, fontId) {
  const key = normText(product);
  const font = fontId ? storage.get('fonts', fontId) : null;
  const at = new Date().toISOString();
  storage.replaceAll(
    MARKET_ENTITY,
    storage.list(MARKET_ENTITY).map((r) => (normText(r.product) === key ? { ...r, no_font: font ? null : true, font_id: font?.id ?? null, tracking_code: font?.tracking_code ?? null, updated_at: at } : r)),
  );
}

/**
 * Hubungkan data ke katalog saat ini: font yang baru ditambahkan langsung dikenali tanpa unggah ulang CSV,
 * dan font yang sudah dihapus tidak lagi menahan datanya. Pilihan "Tanpa font" dari user dihormati.
 */
export function resolveFonts(metrics, fonts) {
  if (!fonts.length) return metrics;
  const index = fontIndex(fonts, metrics);
  const ids = new Set(fonts.map((f) => f.id));
  const seen = new Map();
  return metrics.map((r) => {
    if (!r.product || r.no_font || ids.has(r.font_id)) return r;
    const key = normText(r.product);
    if (!seen.has(key)) seen.set(key, matchFont(r.product, '', index)?.id ?? null);
    return seen.get(key) === (r.font_id ?? null) ? r : { ...r, font_id: seen.get(key) };
  });
}

/** Ingat susunan kolom yang dikoreksi user untuk file berformat sama (hanya di browser ini). */
export function readMapping(file) {
  const m = storage.getPref(MAPPING_PREF, {})?.[file.signature];
  if (!m || !Object.values(m.columns ?? {}).every((i) => i < file.headers.length)) return null;
  if (m.v === MAPPING_VERSION) return m;
  // Disimpan sebelum kolom-kolom ini dikenali: lengkapi dari tebakan, pilihan lain tetap.
  const used = new Set(Object.values(m.columns));
  const extra = ['product', 'gross', 'taxes', 'license', 'refunded'].filter((k) => file.columns[k] != null && m.columns[k] == null && !used.has(file.columns[k]));
  return { ...m, columns: { ...m.columns, ...Object.fromEntries(extra.map((k) => [k, file.columns[k]])) } };
}
export function rememberMapping(signature, mapping) {
  const all = Object.entries({ ...storage.getPref(MAPPING_PREF, {}), [signature]: { ...mapping, v: MAPPING_VERSION } });
  storage.setPref(MAPPING_PREF, Object.fromEntries(all.slice(-40)));
}

// ---------------------------------------------------------------------------
// Evaluasi
// ---------------------------------------------------------------------------
export const shiftMonth = (month, by) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
export const monthRange = (from, to) => {
  const out = [];
  for (let m = from; m <= to && out.length < 240; m = shiftMonth(m, 1)) out.push(m);
  return out;
};

/** Mata uang pada data, terbanyak dulu. Pendapatan beda mata uang tidak pernah dijumlahkan. */
export function currenciesOf(metrics) {
  const n = {};
  for (const r of metrics) if (r.revenue) n[r.currency] = (n[r.currency] ?? 0) + 1;
  return Object.keys(n).sort((a, b) => n[b] - n[a]);
}

/**
 * Konversi hanya dihitung pada bulan & kanal yang punya data penjualan DAN traffic,
 * agar traffic tanpa laporan penjualan tidak membuat angkanya terlihat buruk.
 */
function conversionOf(rows, pairs) {
  const both = rows.filter((r) => pairs.has(`${r.marketplace}|${r.month}`));
  const views = sum(both, 'views');
  return { views, sales: sum(both, 'sales'), rate: views ? sum(both, 'sales') / views : null };
}

function totalsOf(rows, currency, pairs) {
  const paid = rows.filter((r) => r.currency === currency);
  const sales = sum(rows, 'sales');
  const paidSales = sum(paid, 'sales');
  const revenue = round(sum(paid, 'revenue'));
  return { sales, revenue, average: paidSales && revenue ? revenue / paidSales : null, views: sum(rows, 'views'), clicks: sum(rows, 'clicks'), likes: sum(rows, 'likes'), gross: round(sum(paid, 'gross')), taxes: round(sum(paid, 'taxes')), downloads: sum(rows, 'downloads'), refunds: sum(rows, 'refunds'), conversion: conversionOf(rows, pairs).rate };
}

/** Penjualan per jenis lisensi, persis seperti namanya di CSV ('' = baris tanpa nama lisensi). */
function licensesOf(rows, currency) {
  const out = new Map();
  for (const r of rows) {
    if (r.currency !== currency) continue;
    for (const [name, v] of Object.entries(r.licenses ?? {})) {
      const x = out.get(name) ?? { name, sales: 0, revenue: 0 };
      out.set(name, { name, sales: x.sales + v.sales, revenue: round(x.revenue + v.revenue) });
    }
  }
  return [...out.values()]
    .filter((x) => x.sales || x.revenue)
    .map((x) => ({ ...x, average: x.sales ? x.revenue / x.sales : null }))
    .sort((a, b) => b.sales - a.sales || b.revenue - a.revenue);
}

/** Ringkasan untuk halaman Analitik & dashboard. `months` = lebar periode (0 = semua); `range` { from, to } = bulan pilihan sendiri. */
export function analyzeMarket(metrics, { channel = '', months = 12, range = null, currency = null } = {}) {
  const data = metrics.filter((r) => /^\d{4}-\d{2}$/.test(r.month ?? '') && (!channel || r.marketplace === channel));
  if (!data.length) return null;
  const cur = currency ?? currenciesOf(data)[0] ?? 'USD';
  const all = [...new Set(data.map((r) => r.month))].sort();
  const to = range?.to ?? all[all.length - 1];
  const from = range?.from ?? (months ? shiftMonth(to, 1 - months) : all[0]);
  const start = range ? from : all.find((m) => m >= from);
  const width = range ? monthRange(from, to).length : months;
  const rows = data.filter((r) => r.month >= from && r.month <= to);
  const before = width ? data.filter((r) => r.month < from && r.month >= shiftMonth(from, -width)) : [];
  const has = (kind) => new Set(data.filter((r) => r.kind === kind).map((r) => `${r.marketplace}|${r.month}`));
  const traffic = has('traffic');
  const pairs = new Set([...has('sales')].filter((k) => traffic.has(k)));

  const totals = totalsOf(rows, cur, pairs);
  const group = (key) => {
    const g = new Map();
    for (const r of rows) {
      const k = key(r);
      if (k != null) g.set(k, [...(g.get(k) ?? []), r]);
    }
    return [...g.entries()];
  };
  const rank = (a, b) => b.revenue - a.revenue || b.sales - a.sales || b.views - a.views;
  const average = totals.conversion;
  const verdictOf = (own, t) => {
    const c = conversionOf(own, pairs);
    if (average && c.views >= MIN_VIEWS && c.rate < average / 2) return 'LOW_CONVERSION';
    if (average && c.views >= MIN_VIEWS && c.sales >= 3 && c.rate >= average * 1.5) return 'STRONG';
    return !t.sales && t.downloads >= MIN_FREE ? 'FREE_ONLY' : null;
  };
  return {
    from: start,
    to,
    currency: cur,
    totals,
    previous: before.length ? totalsOf(before, cur, pairs) : null,
    byMonth: monthRange(start, to).map((month) => ({ month, ...totalsOf(rows.filter((r) => r.month === month), cur, pairs) })),
    byChannel: group((r) => r.marketplace).map(([key, own]) => ({ key, ...totalsOf(own, cur, pairs) })).sort(rank),
    byFont: group((r) => r.font_id).map(([id, own]) => {
      const t = totalsOf(own, cur, pairs);
      return { id, ...t, verdict: verdictOf(own, t) };
    }).sort(rank),
    byLicense: licensesOf(rows, cur),
    unlinked: group((r) => (r.font_id || !r.product ? null : normText(r.product))).map(([key, own]) => ({ key, product: own[0].product, ...totalsOf(own, cur, pairs) })).sort(rank),
  };
}
