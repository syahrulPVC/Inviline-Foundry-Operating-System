/** Uji pembaca CSV analitik kanal & evaluasinya (src/services/marketCsv.js, marketService.js). Jalankan: npm run check:market */
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.window = { localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) }, addEventListener() {} };
const { default: storage } = await import('../src/services/storageService.js');
const C = await import('../src/services/marketCsv.js');
const M = await import('../src/services/marketService.js');

const read = (text, name = 'x.csv', extra = {}) => {
  const a = C.analyzeCsv(text, name);
  return { a, r: C.aggregate(a, { ...a, ...extra }) };
};
const pick = (groups, kind, month, product = null) => groups.find((g) => g.kind === kind && g.month === month && (product == null || g.product === product))?.metrics;

// --- angka & tanggal
for (const [s, comma, n] of [['US$1,234.50', false, 1234.5], ['(12.00)', false, -12], ['-$5', false, -5], ['1.234,50 €', true, 1234.5], ['—', false, null], ['', false, null], ['1,234', false, 1234]]) assert.equal(C.parseNumber(s, comma), n, s);
assert.equal(C.usesCommaDecimal(['12,50', '3,00']), true);
assert.equal(C.usesCommaDecimal(['1,234', '20']), false);
assert.equal(C.usesCommaDecimal(['1.234', '980'], true), true);
for (const [s, o, m] of [['2026-11-03T10:00:00Z', 'MDY', '2026-11'], ['20261103', 'MDY', '2026-11'], ['03/11/2026', 'DMY', '2026-11'], ['03/11/2026', 'MDY', '2026-03'], ['Nov 3, 2026', 'MDY', '2026-11'], ['3 Agustus 2026', 'MDY', '2026-08'], ['Nov-26', 'MDY', '2026-11'], ['11/2026', 'MDY', '2026-11'], ['99', 'MDY', null], ['Regular', 'MDY', null], ['2026-13-01', 'MDY', null]]) assert.equal(C.parseMonth(s, o), m, s);
assert.equal(C.parseMonth('November', 'MDY', '2026'), '2026-11');
assert.deepEqual(C.detectDateOrder(['03/11/2026', '25/11/2026']), { order: 'DMY', ambiguous: false });
assert.equal(C.detectDateOrder(['03/11/2026']).ambiguous, true);
assert.equal(C.monthFromName('earnings_november_2026.csv'), '2026-11');
assert.equal(C.monthFromName('sales-2026-07.csv'), '2026-07');
assert.equal(C.monthFromName('laporan.csv'), null);

// --- daftar pesanan: satu baris = satu penjualan; $0 = unduhan gratis; refund tidak dihitung; data pembeli dibuang
let { a, r } = read(`Purchase ID,Item Name,Buyer Name,Purchase Email,Purchase Date,Sale Price ($),Fees ($),Net Total ($),Refunded?
1,Cuppy Funny - Playful Display Font,Budi,budi@contoh.com,2026-11-02,30,3,27,0
2,Cuppy Funny - Playful Display Font,Ani,ani@contoh.com,2026-11-09,30,3,27,0
3,Cuppy Funny Demo,Joe,joe@contoh.com,2026-11-10,0,0,0,0
4,Leminew,Sam,sam@contoh.com,2026-12-01,30,3,27,1
Total,,,,,,,81,
`, 'export.csv');
assert.equal(a.channel, 'gumroad');
assert.deepEqual([a.countRows, C.kindsOf(a.columns, true)], [true, ['sales']]);
assert.deepEqual(pick(r.groups, 'sales', '2026-11', 'Cuppy Funny - Playful Display Font'), { sales: 2, revenue: 54, gross: 60 });
assert.deepEqual(pick(r.groups, 'sales', '2026-11', 'Cuppy Funny Demo'), { downloads: 1 });
assert.deepEqual(pick(r.groups, 'sales', '2026-12'), { refunds: 1 });
assert.equal(r.skipped.TOTAL, 1);
assert.ok(!/contoh\.com|Budi/.test(JSON.stringify(r)), 'data pembeli tidak boleh ikut tersimpan');

// --- traffic dengan baris pembuka & tab UTF-16
const ga = '# Laporan\n# 20261101-20261130\n\nPage path\tViews\tTotal users\n/fonts/cuppy-funny\t1.250\t900\n/about\t80\t60\n';
const utf16 = new Uint8Array(2 + ga.length * 2);
utf16.set([0xff, 0xfe]);
[...ga].forEach((ch, i) => { utf16[2 + i * 2] = ch.charCodeAt(0); });
({ a, r } = read(C.decodeCsv(utf16.buffer), 'inviline-pages-2026-11.csv'));
assert.deepEqual([a.channel, a.month, C.kindsOf(a.columns)], ['inviline_web', '2026-11', ['traffic']]);
assert.deepEqual(pick(r.groups, 'traffic', '2026-11', '/fonts/cuppy-funny'), { views: 1250 });

// --- satu file berisi traffic + penjualan, pemisah titik koma & desimal koma
({ a, r } = read('Tanggal;Produk;Dilihat;Terjual;Pendapatan\n25/11/2026;Leminew;1.200;3;45,50\n26/11/2026;Leminew;300;0;0,00\n'));
assert.deepEqual([a.order, C.kindsOf(a.columns)], ['DMY', ['sales', 'traffic']]);
assert.deepEqual(pick(r.groups, 'sales', '2026-11'), { sales: 3, revenue: 45.5 });
assert.deepEqual(pick(r.groups, 'traffic', '2026-11'), { views: 1500 });

// --- "Sales" bisa berarti uang atau jumlah; mata uang dari simbol/kolom
({ a } = read('Month,Product,Sales\n2026-11,Leminew,$45.00\n'));
assert.deepEqual([a.columns.revenue, a.columns.sales], [2, undefined]);
({ a } = read('Month,Product,Sales\n2026-11,Leminew,4\n'));
assert.deepEqual([a.columns.revenue, a.columns.sales], [undefined, 2]);
({ r } = read('Month,Product,Units,Royalty\n2026-11,Leminew,2,€10.00\n2026-11,Leminew,1,$5.00\n'));
assert.deepEqual(r.groups.map((g) => [g.currency, g.metrics.revenue]), [['EUR', 10], ['USD', 5]]);
({ r } = read('Bulan,Produk,Terjual,Pendapatan\n2026-11,Leminew,2,Rp 45.000\n'));
assert.deepEqual([r.groups[0].currency, r.groups[0].metrics.revenue], ['IDR', 45000]);
({ r } = read('Month,Year,Font,Qty,Unit Price\nNovember,2026,Leminew,3,$10.00\n'));
assert.deepEqual(r.groups[0].metrics, { sales: 3, revenue: 30 });
// tanpa tanggal: bulan wajib dipilih
({ r } = read('Product,Views\nLeminew,10\n'));
assert.deepEqual([r.groups.length, r.skipped.NO_DATE], [0, 1]);

// --- file yang bukan CSV
const code = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };
const bytes = (s) => new TextEncoder().encode(s).buffer;
assert.equal(code(() => C.decodeCsv(bytes('PK\u0003\u0004xx'))), 'MARKET_XLSX');
assert.equal(code(() => C.decodeCsv(bytes('<!doctype html><p>'))), 'MARKET_NOT_CSV');
assert.equal(code(() => C.decodeCsv(bytes('  \n'))), 'MARKET_EMPTY');
assert.equal(code(() => C.analyzeCsv('Date,Views\n')), 'MARKET_EMPTY');
assert.equal(code(() => C.analyzeCsv('Date,Views\n"2026-11-01,5\n')), 'MARKET_BROKEN');

// --- pencocokan nama produk
const font = (id, name, extra = {}) => ({ id, name, tracking_code: `INV-${id}`, channels: [], ...extra });
const fonts = [font('1', 'Cuppy Funny'), font('2', 'Leminew'), font('3', 'Cuppy'), font('4', 'Display'), font('5', 'Moon', { channels: [{ sku: 'MF-77', name: 'Toko Sendiri' }] })];
const index = M.fontIndex(fonts);
for (const [p, sku, id] of [['CuppyFunny', '', '1'], ['Cuppy Funny - Playful Display Font', '', '1'], ['/fonts/cuppy-funny/', '', '1'], ['Cuppy | Cute Font', '', '3'], ['Best Display Font', '', null], ['Leminew & Cuppy Funny Bundle', '', null], ['Under the moon', '', null], ['apa saja', 'mf-77', '5'], ['', '', null]]) assert.equal(M.matchFont(p, sku, index)?.id ?? null, id, p);
assert.ok(M.channelOptions(fonts).some((c) => c.key === 'Toko Sendiri'));

assert.deepEqual([24.5, 126, 1430.4].map((x) => M.formatMoney(x, 'USD', 'en-US')), ['$24.50', '$126', '$1,430']);

// --- impor: ganti, tambah, ulang, hapus
storage.replaceAll('fonts', fonts);
const load = (text, name, opts = {}) => {
  const x = read(text, name);
  const o = { channel: 'myfonts', hash: x.a.hash, file: name, ...opts };
  const plan = M.planMarketImport(x.r.groups, o);
  M.applyMarketImport(plan, o);
  return plan;
};
const total = (k) => storage.list(M.MARKET_ENTITY).reduce((s, x) => s + (x[k] ?? 0), 0);
const f1 = 'Date,Font,Units,Royalty\n2026-11-02,Cuppy Funny,2,20.00\n2026-11-03,Paket Hemat,1,9.00\n';
load(f1, 'a.csv');
assert.equal(load(f1, 'a.csv').repeated, true);
assert.deepEqual([total('sales'), total('revenue')], [3, 29], 'file sama tidak dihitung dua kali');
const f2 = 'Date,Font,Units,Royalty\n2026-11-20,Cuppy Funny,5,50.00\n';
assert.equal(load(f2, 'b.csv', { mode: 'add' }).conflicts, 1);
assert.equal(total('sales'), 8);
load(f2, 'b.csv', { mode: 'replace' });
assert.equal(total('sales'), 6);
assert.deepEqual(M.listImports(storage.list(M.MARKET_ENTITY)).map((x) => x.file).sort(), ['a.csv', 'b.csv']);
M.linkProduct('paket hemat', '2');
assert.equal(load('Date,Font,Units\n2026-12-01,Paket Hemat,1\n', 'c.csv').items[0].font.id, '2', 'pasangan produk diingat');
for (const x of M.listImports(storage.list(M.MARKET_ENTITY))) M.removeImport(x.hash);
assert.equal(storage.list(M.MARKET_ENTITY).length, 0);

// --- format Creative Market: lisensi, pajak, harga jual; font yang ditambahkan belakangan terhubung sendiri
const cm = `Date,Status,Product,Customer,Price,Earnings,Taxes,License
2026-12-27,,"Everyday Motion - Handwritten Script",a1,50.00,17.50,7.50,"Webfont: 100K pageviews/month"
2026-12-27,,"Everyday Motion - Handwritten Script",a1,25.00,7.44,3.18,Desktop
2026-12-10,,"Regalia Noire Script Pro Regular",b2,12.00,4.20,1.80,Desktop
2026-11-30,,"Dreadglyph – Metal Horror Typeface",c3,45.00,22.50,0.00,Desktop
`;
// Pilihan kolom lama (sebelum pajak & lisensi dikenali) dilengkapi, pilihan user lain tetap.
const file = C.analyzeCsv(cm, 'Creative Market Sales (1).csv');
storage.setPref('market_mapping', { [file.signature]: { columns: { date: 0, product: 2, revenue: 5 }, countRows: true, channel: 'creative_market' } });
assert.deepEqual(M.readMapping(file).columns, { date: 0, product: 2, revenue: 5, refunded: 1, gross: 4, taxes: 6, license: 7 });
M.rememberMapping(file.signature, { columns: { date: 0, product: 2, revenue: 5 }, countRows: true });
assert.equal(M.readMapping(file).columns.taxes, undefined, 'kolom yang sengaja diabaikan tidak kembali');
load(cm, 'cm.csv', { channel: 'creative_market' });
const view = (list) => M.analyzeMarket(M.resolveFonts(storage.list(M.MARKET_ENTITY), list));
let v = view(fonts);
assert.deepEqual([v.totals.sales, v.totals.revenue, v.totals.gross, v.totals.taxes], [4, 51.64, 132, 12.48]);
assert.deepEqual(v.byLicense.map((l) => [l.name, l.sales, l.revenue]), [['Desktop', 3, 34.14], ['Webfont: 100K pageviews/month', 1, 17.5]]);
assert.deepEqual([v.byFont.length, v.unlinked.length], [0, 3]);
const later = [...fonts, font('6', 'Regalia Noire'), font('7', 'Dreadglyph')];
v = view(later);
assert.deepEqual([v.byFont.map((f) => f.id).sort(), v.unlinked.length], [['6', '7'], 1]);
storage.replaceAll('fonts', later);
M.linkProduct('Dreadglyph – Metal Horror Typeface', null);
assert.deepEqual(view(later).byFont.map((f) => f.id), ['6'], 'pilihan Tanpa font dihormati');
load(cm, 'cm.csv', { channel: 'creative_market' });
assert.deepEqual([view(later).byFont.map((f) => f.id), view(later).totals.sales], [['6'], 4], 'unggah ulang tidak dobel & pilihan tetap');
storage.replaceAll(M.MARKET_ENTITY, []);
storage.replaceAll('fonts', fonts);

// --- format MyFonts: "Fonts" = nama font, "Price paid" = harga jual, jumlah lisensi bukan jumlah terjual, refund = baris minus
const mf = `"Order Number",Source,Date,Country,Foundry,Fonts,"Custom SkuID","External SKUId","License type","License Quantity","License Until","Price paid",Share,Earnings,"Is Refund","Note as order notes"
1,MyFonts,11/01/2026,US,Inviline,"Cuppy Funny",11,,Desktop,1,Perpetual,15,50.00%,7.5,,
2,MyFonts,11/25/2026,US,Inviline,"Leminew",12,01415226,,"10,000",-,30,50.00%,15,,
3,MyFonts,11/26/2026,US,Inviline,"Leminew",12,01415226,Desktop,1,Perpetual,-30,50.00%,-15,1,
`;
({ a, r } = read(mf, 'laporan.csv'));
assert.deepEqual([a.channel, a.order, a.countRows, a.headers[a.columns.product], a.columns.sales], ['myfonts', 'MDY', true, 'Fonts', undefined]);
assert.deepEqual(pick(r.groups, 'sales', '2026-11', 'Cuppy Funny'), { sales: 1, revenue: 7.5, gross: 15 });
assert.deepEqual(pick(r.groups, 'sales', '2026-11', 'Leminew'), { sales: 1, revenue: 0, gross: 30, refunds: 1 });
({ a } = read('Date,Fonts,Earnings\n2026-11-01,3,9.00\n'));
assert.equal(a.columns.product, undefined, 'kolom Fonts berisi angka bukan nama font');
({ r } = read('Purchase ID,Item Name,Purchase Date,Net Total ($),Variants\n1,Leminew,2026-12-05,0.94,(Demo Version)\n2,Leminew,2026-12-06,20.00,(Full Version)\n'));
assert.deepEqual(Object.keys(r.groups[0].licenses), ['Demo Version', 'Full Version']);

// --- evaluasi
load('Month,Font,Views,Units,Royalty\n2026-10,Cuppy Funny,100,5,50\n2026-11,Cuppy Funny,200,20,200\n2026-11,Leminew,1000,5,50\n', 'd.csv');
load('Month,Font,Views\n2026-11,Moon,5000\n', 'e.csv', { channel: 'behance' });
let e = M.analyzeMarket(storage.list(M.MARKET_ENTITY), { months: 1 });
assert.deepEqual([e.totals.sales, e.totals.revenue, e.totals.views, e.previous.sales, e.totals.average], [25, 250, 6200, 5, 10]);
assert.equal(e.totals.conversion, 25 / 1200, 'traffic tanpa laporan penjualan tidak ikut konversi');
assert.deepEqual(e.byFont.map((f) => [f.id, f.verdict]), [['1', 'STRONG'], ['2', 'LOW_CONVERSION'], ['5', null]]);
e = M.analyzeMarket(storage.list(M.MARKET_ENTITY), { months: 0, channel: 'myfonts' });
assert.deepEqual(e.byMonth.map((m) => [m.month, m.sales]), [['2026-10', 5], ['2026-11', 25]]);
// rentang bulan pilihan sendiri: satu file berisi banyak bulan dipilah per bulan
storage.replaceAll(M.MARKET_ENTITY, []);
load('Date,Font,Units,Royalty\n2025-12-31,Leminew,1,10\n2026-01-01,Leminew,2,20\n2026-02-28,Leminew,3,30\n2026-04-01,Leminew,4,40\n', 'tahunan.csv');
const ranged = (from, to) => M.analyzeMarket(storage.list(M.MARKET_ENTITY), { range: { from, to } });
e = ranged('2026-01', '2026-02');
assert.deepEqual([e.from, e.to, e.totals.sales, e.totals.revenue, e.previous.sales], ['2026-01', '2026-02', 5, 50, 1]);
assert.deepEqual(ranged('2026-02', '2026-04').byMonth.map((m) => [m.month, m.sales]), [['2026-02', 3], ['2026-03', 0], ['2026-04', 4]]);
assert.deepEqual([ranged('2026-03', '2026-03').totals.sales, ranged('2026-03', '2026-03').byChannel], [0, []]);
assert.equal(M.analyzeMarket(storage.list(M.MARKET_ENTITY), { months: 1 }).totals.sales, 4);
assert.equal(M.analyzeMarket([]), null);
assert.equal(M.shiftMonth('2026-01', -1), '2025-12');

// --- file besar tetap cepat
const big = `Purchase ID,Item Name,Purchase Date,Net Total ($)\n${Array.from({ length: 50000 }, (_, i) => `${i},Font ${i % 150},2026-${String((i % 12) + 1).padStart(2, '0')}-05,27`).join('\n')}`;
const t0 = performance.now();
assert.equal(read(big).r.groups.length, 300);
console.log(`  50.000 baris dibaca dalam ${Math.round(performance.now() - t0)} ms`);
console.log('CSV analitik OK — pembacaan, pencocokan font, impor ulang, dan evaluasi lolos.');
