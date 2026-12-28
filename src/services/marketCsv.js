/**
 * marketCsv — pembaca murni (tanpa DOM/storage) untuk CSV analitik dari kanal mana pun.
 *
 * Alur: decodeCsv → analyzeCsv (tebak baris header, arti kolom, kanal) → aggregate
 * (jumlah per bulan × produk × jenis data). Tebakan selalu bisa dikoreksi user di dialog impor.
 *
 * Data pembeli (nama, email, alamat, nomor pesanan) tidak pernah ikut keluar dari `aggregate`:
 * hanya angka ringkasan per produk yang disimpan.
 */
import { CSV_DELIMITERS, CsvParseError, parseCsv, unprotect } from '../lib/csv.js';

export const MARKET_FILE_LIMIT = 20 * 1024 * 1024;
export const MARKET_ROW_LIMIT = 100000;

/** Angka yang disimpan, dikelompokkan per jenis data → kunci i18n `mkt.kind_<id>`. */
export const KIND_METRICS = {
  sales: ['sales', 'revenue', 'gross', 'taxes', 'downloads', 'refunds'],
  traffic: ['views', 'clicks', 'likes'],
};
export const MARKET_KINDS = Object.keys(KIND_METRICS);
/** Arti kolom yang bisa dipilih user → kunci i18n `mkt.role_<id>`. */
export const COLUMN_ROLES = ['date', 'year', 'product', 'sku', 'sales', 'revenue', 'unit_price', 'gross', 'taxes', 'license', 'currency', 'refunded', 'order', 'downloads', 'views', 'clicks', 'likes'];
export const DATE_ORDERS = ['DMY', 'MDY'];
/** Kode galat → kunci i18n `errors.<code>`. */
export const MARKET_ERRORS = ['MARKET_XLSX', 'MARKET_NOT_CSV', 'MARKET_TOO_LARGE', 'MARKET_EMPTY', 'MARKET_BROKEN'];
/** Alasan baris dilewati → kunci i18n `mkt.skip_<id>`. */
export const SKIP_REASONS = ['NO_DATE', 'TOTAL', 'NO_NUMBER', 'REFUNDED'];

export class MarketCsvError extends Error {
  constructor(code, params = {}) {
    super(code);
    this.code = code;
    this.params = params;
  }
}

export const normText = (s) =>
  String(s ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Header: buang keterangan mata uang/satuan, mis. "Net Total ($)" → "net total". */
const normHeader = (h) => normText(String(h ?? '').replace(/\((?:[^\p{L}]*|usd|us\$|eur|gbp|idr|utc)\)/giu, ' ')).replace(/ (usd|idr|eur)$/, '');

/** Urutan = prioritas bila beberapa kolom cocok dengan arti yang sama. */
const HEADERS = {
  date: ['date', 'purchase date', 'order date', 'sale date', 'sales date', 'transaction date', 'date sold', 'sold at', 'sold on', 'paid at', 'payment date', 'created at', 'day', 'month', 'period', 'reporting period', 'report date', 'statement date', 'year month', 'month year', 'tanggal', 'bulan', 'periode'],
  year: ['year', 'tahun'],
  product: ['product name', 'product', 'product title', 'item name', 'item', 'item title', 'font name', 'font', 'font family', 'family name', 'family', 'lineitem name', 'fonts', 'listing title', 'listing', 'asset name', 'asset', 'design', 'design name', 'nama produk', 'produk', 'title', 'pin title', 'post title', 'project', 'project name', 'page title', 'page title and screen name', 'page title and screen class', 'page path', 'page path and screen class', 'landing page', 'page', 'top pages', 'product url', 'url', 'name', 'description'],
  sku: ['sku', 'product sku', 'lineitem sku', 'tracking code'],
  sales: ['quantity', 'qty', 'units sold', 'units', 'net units', 'items sold', 'licenses sold', 'number of sales', 'sales count', 'qty sold', 'sale quantity', 'lineitem quantity', 'sold', 'purchases', 'orders', 'jumlah terjual', 'terjual', 'sales', 'total sales', 'penjualan'],
  revenue: ['net total', 'net revenue', 'net earnings', 'your earnings', 'author earnings', 'seller earnings', 'earnings', 'earning', 'total earnings', 'net sales', 'net amount', 'royalty amount', 'royalties', 'royalty', 'your share', 'partner share', 'amount earned', 'commission', 'payout', 'net', 'revenue', 'total revenue', 'income', 'pendapatan', 'penghasilan', 'sales', 'total sales', 'penjualan', 'subtotal', 'amount', 'total', 'sale price', 'order total', 'total price', 'price', 'harga'],
  unit_price: ['unit price', 'lineitem price', 'price per unit', 'harga satuan'],
  gross: ['gross sales', 'gross revenue', 'gross', 'gross amount', 'sale price', 'price paid', 'customer paid', 'amount paid', 'list price', 'subtotal', 'total', 'price'],
  taxes: ['taxes', 'tax', 'tax withheld', 'withholding tax', 'withholding', 'tax amount', 'pajak'],
  license: ['license', 'licence', 'license type', 'licence type', 'license name', 'lisensi', 'jenis lisensi', 'variants', 'variant'],
  currency: ['currency', 'currency code', 'payout currency', 'mata uang'],
  refunded: ['fully refunded', 'refunded', 'is refunded', 'is refund', 'refund', 'financial status', 'order status', 'payment status', 'transaction status', 'status'],
  order: ['purchase id', 'order id', 'order number', 'order no', 'order', 'transaction id', 'transaction', 'sale id', 'invoice', 'invoice number', 'invoice id', 'receipt id', 'buyer', 'buyer name', 'buyer email', 'purchase email', 'customer', 'customer email', 'customer name', 'email'],
  downloads: ['downloads', 'total downloads', 'free downloads', 'download count', 'unduhan'],
  views: ['views', 'product views', 'item views', 'listing views', 'page views', 'pageviews', 'screen page views', 'total views', 'project views', 'unique views', 'impressions', 'sessions', 'visits', 'visitors', 'total users', 'users', 'reach', 'traffic', 'tayangan', 'dilihat', 'kunjungan'],
  clicks: ['clicks', 'pin clicks', 'outbound clicks', 'link clicks', 'url clicks', 'total clicks', 'click throughs', 'klik'],
  likes: ['likes', 'saves', 'appreciations', 'favorites', 'favourites', 'engagements', 'engagement', 'wishlist', 'suka', 'disimpan'],
};
/** Kolom yang tetap angka uang/jumlah walau namanya sama → ditentukan dari isinya. */
const MONEY_OR_COUNT = new Set(['sales', 'total sales', 'penjualan']);
const KNOWN_HEADERS = new Set(Object.values(HEADERS).flat());
const DATE_RE = /\b(date|tanggal)\b/;
const NOT_SALE_DATE = /refund|publish|update|upload|birth|expir|due|release|payout|signup|start|end/;

// ---------------------------------------------------------------------------
// Teks file
// ---------------------------------------------------------------------------
/** ArrayBuffer → teks. Mengenali UTF-8, UTF-16 (ekspor tab dari beberapa marketplace), dan Windows-1252. */
export function decodeCsv(buffer) {
  const b = new Uint8Array(buffer);
  if (b.length > MARKET_FILE_LIMIT) throw new MarketCsvError('MARKET_TOO_LARGE', { max: `${MARKET_FILE_LIMIT / 1024 / 1024} MB` });
  if ((b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0xd0 && b[1] === 0xcf)) throw new MarketCsvError('MARKET_XLSX');
  let text;
  if (b[0] === 0xff && b[1] === 0xfe) text = new TextDecoder('utf-16le').decode(b);
  else if (b[0] === 0xfe && b[1] === 0xff) text = new TextDecoder('utf-16be').decode(b);
  else if (b.length > 3 && b[1] === 0 && b[3] === 0) text = new TextDecoder('utf-16le').decode(b);
  else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(b);
    } catch {
      text = new TextDecoder('windows-1252').decode(b);
    }
  }
  text = text.replace(/^\ufeff/, '');
  if (!text.trim()) throw new MarketCsvError('MARKET_EMPTY');
  if (text.includes('\u0000') || /^\s*(<!doctype|<html|%pdf|[{[])/i.test(text)) throw new MarketCsvError('MARKET_NOT_CSV');
  return text;
}

/** Sidik isi file: file yang sama tidak pernah dihitung dua kali. */
export function hashText(s) {
  let a = 0x811c9dc5;
  let b = 0x1b873593;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 13);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

// ---------------------------------------------------------------------------
// Angka & tanggal
// ---------------------------------------------------------------------------
const SYMBOLS = [['€', 'EUR'], ['£', 'GBP'], ['¥', 'JPY'], ['Rp', 'IDR'], ['A$', 'AUD'], ['C$', 'CAD'], ['$', 'USD']];
const symbolOf = (s) => SYMBOLS.find(([k]) => String(s).includes(k))?.[1] ?? null;

/** Apakah kolom memakai koma sebagai desimal (1.234,50)? Dinilai dari seluruh isi kolom. */
export function usesCommaDecimal(values, integer = false) {
  let comma = 0;
  let dot = 0;
  let dotThousands = 0;
  for (const raw of values) {
    const s = String(raw).replace(/[^\d.,]/g, '');
    const c = s.lastIndexOf(',');
    const d = s.lastIndexOf('.');
    if (c >= 0 && d >= 0) c > d ? (comma += 1) : (dot += 1);
    else if (c >= 0 && !/^\d{1,3}(,\d{3})+$/.test(s)) comma += 1;
    else if (d >= 0) {
      if (!/^\d{1,3}(\.\d{3})+$/.test(s)) dot += 1;
      else if (integer || s.indexOf('.') !== d) dotThousands += 1;
    }
  }
  return comma > dot || (dotThousands > 0 && dot === 0);
}

/** Teks angka ("US$1,234.50", "(12.00)", "1.234,5") → number; bukan angka → null. */
export function parseNumber(raw, commaDecimal = false) {
  const s = String(raw ?? '').trim();
  if (!/\d/.test(s) || /[a-z]{4,}/i.test(s)) return null;
  const negative = /^\(.*\)$/.test(s) || /^[^\d]*[-−]/.test(s);
  let n = s.replace(/[^\d.,]/g, '').replace(/^[.,](?=\D)|[.,]$/g, '');
  n = commaDecimal ? n.replace(/\./g, '').replace(',', '.') : n.replace(/,/g, '');
  const v = Number(n);
  return Number.isFinite(v) ? (negative ? -v : v) : null;
}

const MONTHS = {};
['jan januari january', 'feb februari february', 'mar maret march', 'apr april', 'may mei', 'jun juni june', 'jul juli july', 'aug agu agt agustus august', 'sep sept september', 'oct okt oktober october', 'nov november nopember', 'dec des desember december'].forEach((names, i) => {
  for (const n of names.split(' ')) MONTHS[n] = i + 1;
});
const ym = (y, m) => {
  const year = Number(y) < 100 ? 2000 + Number(y) : Number(y);
  return m >= 1 && m <= 12 && year >= 1990 && year <= 2100 ? `${year}-${String(m).padStart(2, '0')}` : null;
};
const NUMERIC_DATE = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})\b/;

/** Sel tanggal → "YYYY-MM" (null bila tidak dikenali). `year` = isi kolom tahun terpisah. */
export function parseMonth(raw, order = 'MDY', year = null) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[/.\-](\d{1,2})(?!\d)/) ?? s.match(/^(\d{4})(\d{2})(?:\d{2})?$/);
  if (m) return ym(m[1], Number(m[2]));
  m = s.match(NUMERIC_DATE);
  if (m) return ym(m[3], Number(order === 'DMY' ? m[2] : m[1]));
  m = s.match(/^(\d{1,2})[/.\-](\d{4})$/);
  if (m) return ym(m[2], Number(m[1]));
  const word = s.toLowerCase().match(/[a-z]+/g)?.map((w) => MONTHS[w]).find(Boolean);
  if (word) {
    const y = s.match(/\b(\d{4})\b/)?.[1] ?? s.match(/[-\s'](\d{2})$/)?.[1] ?? year;
    return y ? ym(String(y).trim(), word) : null;
  }
  return year && /^\d{1,2}$/.test(s) ? ym(String(year).trim(), Number(s)) : null;
}

/** Urutan hari/bulan untuk 03/11/2026: pasti bila ada angka > 12, selain itu `ambiguous`. */
export function detectDateOrder(values, fallback = 'MDY') {
  let seen = false;
  for (const v of values) {
    const m = String(v).trim().match(NUMERIC_DATE);
    if (!m) continue;
    seen = true;
    if (Number(m[1]) > 12) return { order: 'DMY', ambiguous: false };
    if (Number(m[2]) > 12) return { order: 'MDY', ambiguous: false };
  }
  return { order: fallback, ambiguous: seen };
}

/** Bulan dari nama file, mis. "sales-2026-11.csv" atau "earnings_november_2026.csv". */
export function monthFromName(name) {
  const s = String(name ?? '').replace(/\.[a-z]+$/i, '');
  const iso = [...s.matchAll(/(?<!\d)(20\d{2})[-_. ]?(0[1-9]|1[0-2])(?!\d{3})/g)].pop();
  if (iso) return ym(iso[1], Number(iso[2]));
  return parseMonth(s.replace(/[_\-.]+/g, ' ')) ?? null;
}

// ---------------------------------------------------------------------------
// Analisis file
// ---------------------------------------------------------------------------
function readTable(text) {
  let best = null;
  let failure = null;
  for (const delimiter of CSV_DELIMITERS) {
    let rows;
    try {
      ({ rows } = parseCsv(text, { delimiter, maxRows: MARKET_ROW_LIMIT + 1 }));
    } catch (err) {
      if (err instanceof CsvParseError) failure = err;
      continue;
    }
    // Beberapa ekspor diawali judul/keterangan: header = baris dengan nama kolom dikenal terbanyak.
    rows.slice(0, 25).forEach(({ cells }, i) => {
      const names = cells.filter((c) => c.trim());
      const known = names.filter((c) => KNOWN_HEADERS.has(normHeader(c)) || DATE_RE.test(normHeader(c))).length;
      const score = known * 10 + Math.min(names.length, 9) - i * 0.5 + (names.length > 1 ? 5 : 0);
      if (rows.length > i + 1 && (!best || score > best.score)) best = { score, rows, at: i, delimiter };
    });
  }
  if (!best) {
    if (failure?.code === 'TOO_MANY_ROWS') throw new MarketCsvError('MARKET_TOO_LARGE', { max: MARKET_ROW_LIMIT.toLocaleString('id') });
    throw new MarketCsvError(failure ? 'MARKET_BROKEN' : 'MARKET_EMPTY');
  }
  const headers = best.rows[best.at].cells.map((c) => c.trim());
  const rows = best.rows.slice(best.at + 1).map((r) => headers.map((_, i) => unprotect((r.cells[i] ?? '').trim())));
  return { headers, rows, delimiter: best.delimiter };
}

const looksMoney = (values) => values.some((v) => symbolOf(v) || /\d[.,]\d{1,2}$/.test(v.trim()));

/** Tebak arti tiap kolom → { role: indexKolom }. */
export function guessColumns(headers, rows) {
  const norm = headers.map(normHeader);
  const used = new Set();
  const map = {};
  const column = (i) => rows.slice(0, 200).map((r) => r[i]);
  for (const role of COLUMN_ROLES) {
    for (const name of HEADERS[role]) {
      const i = norm.findIndex((h, k) => {
        if (h !== name || used.has(k)) return false;
        // "Fonts" berisi nama font (MyFonts), tetapi bisa juga jumlah font.
        if (name === 'fonts') return column(k).some((v) => /\p{L}/u.test(v ?? ''));
        if (!MONEY_OR_COUNT.has(name)) return true;
        return looksMoney(column(k)) === (role === 'revenue');
      });
      if (i < 0) continue;
      map[role] = i;
      used.add(i);
      break;
    }
    if (role === 'date' && map.date == null) {
      const i = norm.findIndex((h) => DATE_RE.test(h) && !NOT_SALE_DATE.test(h));
      if (i >= 0) {
        map.date = i;
        used.add(i);
      }
    }
  }
  return map;
}

const CHANNEL_HINTS = [
  ['creative_market', /creative ?market/],
  ['creative_fabrica', /creative ?fabrica/],
  ['gumroad', /gumroad/],
  ['envato_elements', /envato|elements/],
  ['myfonts', /my ?fonts|monotype|external skuid/],
  ['behance', /behance|appreciations/],
  ['pinterest', /pinterest|pin (clicks|title|id)/],
  ['instagram', /instagram/],
  ['inviline_web', /inviline|page path|google analytics/],
];

/** Tebak kanal dari nama file, header, lalu contoh isi. null bila tidak ada petunjuk. */
export function guessChannel(fileName, headers, rows) {
  const name = normText(fileName);
  const head = headers.map(normHeader).join(' | ');
  const body = normText(rows.slice(0, 20).flat().filter((c) => /https?:|www\.|\.com/i.test(c)).join(' '));
  for (const text of [name, head, body]) {
    const hit = CHANNEL_HINTS.find(([, re]) => re.test(text));
    if (hit) return hit[0];
  }
  return /purchase id/.test(head) && /net total/.test(head) ? 'gumroad' : null;
}

/** Jenis data yang bisa diambil dari kolom terpilih (boleh lebih dari satu). */
export const kindsOf = (columns, countRows = false) =>
  MARKET_KINDS.filter((k) => KIND_METRICS[k].some((m) => columns[m] != null) || (k === 'sales' && (columns.unit_price != null || countRows)));

/** Baca teks CSV → tabel + tebakan awal untuk dialog impor. */
export function analyzeCsv(text, fileName = '') {
  const { headers, rows, delimiter } = readTable(text);
  const columns = guessColumns(headers, rows);
  return {
    file_name: fileName,
    hash: hashText(text),
    headers,
    rows,
    signature: hashText(headers.map(normHeader).join('|')),
    delimiter,
    ...guessOptions({ headers, rows, delimiter }, columns),
    channel: guessChannel(fileName, headers, rows),
    month: columns.date == null ? monthFromName(fileName) : null,
  };
}

/** Pilihan turunan dari kolom: urutan tanggal & apakah satu baris = satu penjualan. */
export function guessOptions({ rows, delimiter }, columns) {
  const dates = columns.date == null ? [] : rows.map((r) => r[columns.date]);
  const { order, ambiguous } = detectDateOrder(dates, delimiter === ';' ? 'DMY' : 'MDY');
  return { columns, order, ambiguous, countRows: columns.sales == null && columns.order != null };
}

const REFUND = (v) => /^(1|true|yes|ya|y)$|refund|cancel|charge ?back|void|failed|batal/i.test(v) && !/not|non|partial|sebagian/i.test(v);
const TOTAL = /^((grand |sub ?)?totals?|jumlah)\s*:?$/i;
const round = (n) => Math.round(n * 100) / 100;

/**
 * Ringkas baris → [{ kind, month, product, sku, currency, metrics, licenses? }] + jumlah baris terlewati.
 * Transaksi Rp0/$0 dihitung sebagai unduhan gratis, bukan penjualan.
 */
export function aggregate(table, { columns: c, order = 'MDY', month = null, countRows = false }) {
  const { rows } = table;
  const skipped = Object.fromEntries(SKIP_REASONS.map((k) => [k, 0]));
  const comma = {};
  for (const k of ['sales', 'revenue', 'unit_price', 'gross', 'taxes', 'downloads', 'views', 'clicks', 'likes']) {
    if (c[k] == null) continue;
    const values = rows.map((r) => r[c[k]]);
    // Hitungan & rupiah tidak punya desimal, jadi "45.000" = empat puluh lima ribu.
    const whole = !['revenue', 'unit_price', 'gross', 'taxes'].includes(k) || /\b(idr|rp)\b/i.test(table.headers[c[k]]) || values.some((v) => /rp/i.test(v)) || (c.currency != null && rows.every((r) => /^idr$/i.test(r[c.currency])));
    comma[k] = usesCommaDecimal(values, whole);
  }
  const num = (r, k) => (c[k] == null ? null : parseNumber(r[c[k]], comma[k]));
  const moneyCols = ['revenue', 'unit_price', 'gross'].filter((k) => c[k] != null);
  const headerCurrency = moneyCols.map((k) => symbolOf(table.headers[c[k]]) ?? table.headers[c[k]].match(/\b(USD|EUR|GBP|IDR|AUD|CAD)\b/i)?.[1]?.toUpperCase()).find(Boolean);
  const kinds = kindsOf(c, countRows);
  const groups = new Map();
  let used = 0;

  for (const r of rows) {
    const product = c.product == null ? '' : r[c.product];
    if (TOTAL.test(product) || (c.date != null && TOTAL.test(r[c.date])) || TOTAL.test(r[0])) {
      skipped.TOTAL += 1;
      continue;
    }
    const when = c.date == null ? month : parseMonth(r[c.date], order, c.year == null ? null : r[c.year]);
    if (!when) {
      skipped.NO_DATE += 1;
      continue;
    }
    const v = Object.fromEntries(Object.keys(comma).map((k) => [k, num(r, k)]));
    const refunded = c.refunded != null && REFUND(r[c.refunded]);
    const m = {};
    if (kinds.includes('sales')) {
      const orderRow = countRows || c.order != null;
      const qty = v.sales ?? (countRows ? 1 : null);
      const revenue = v.revenue ?? (v.unit_price != null ? v.unit_price * (qty ?? 1) : null);
      if (refunded || (orderRow && revenue < 0)) {
        m.refunds = Math.abs(qty ?? 1);
        // Baris refund terpisah bernilai minus dan mengurangi pendapatan; pesanan yang ditandai refund cukup tidak dihitung.
        if (revenue < 0) m.revenue = revenue;
      } else {
        const free = orderRow && revenue === 0;
        if (qty != null) m[free ? 'downloads' : 'sales'] = qty;
        if (revenue != null) m.revenue = revenue;
        if (v.gross != null) m.gross = v.gross;
        if (v.taxes != null) m.taxes = Math.abs(v.taxes);
        if (v.downloads != null) m.downloads = (m.downloads ?? 0) + v.downloads;
      }
    }
    for (const k of KIND_METRICS.traffic) if (v[k] != null) m[k] = v[k];
    if (!Object.values(m).some((x) => x !== 0)) {
      skipped.NO_NUMBER += 1;
      continue;
    }
    if (refunded) skipped.REFUNDED += 1;
    else used += 1;
    const cell = c.currency == null ? '' : r[c.currency].toUpperCase();
    const currency = /^[A-Z]{3}$/.test(cell) ? cell : moneyCols.map((k) => symbolOf(r[c[k]])).find(Boolean) ?? headerCurrency ?? 'USD';
    for (const kind of kinds) {
      const own = KIND_METRICS[kind].filter((k) => m[k]);
      if (!own.length) continue;
      const cur = kind === 'sales' ? currency : null;
      const key = JSON.stringify([kind, when, normText(product), cur]);
      const g = groups.get(key) ?? { kind, month: when, product, sku: c.sku == null ? '' : r[c.sku], currency: cur, metrics: {} };
      for (const k of own) g.metrics[k] = round((g.metrics[k] ?? 0) + m[k]);
      if (kind === 'sales' && c.license != null && !m.refunds) {
        const name = r[c.license].replace(/^\((.*)\)$/, '$1');
        const l = ((g.licenses ??= {})[name] ??= { sales: 0, revenue: 0 });
        l.sales += m.sales ?? 0;
        l.revenue = round(l.revenue + (m.revenue ?? 0));
      }
      groups.set(key, g);
    }
  }
  return { groups: [...groups.values()], used, skipped };
}
