/** Uji deduplikasi alert QC & pemotongan detail Unicode (src/services/qcAlerts.js). Jalankan: npm run check:alerts */
import assert from 'node:assert/strict';
import { groupQcAlerts, openQcAlerts, splitUnicodeDetail } from '../src/services/qcAlerts.js';

const alert = (id, style, version, codes, extra = {}) => ({
  id,
  font_id: 'f1',
  type: 'QC_ALERT',
  resolved: false,
  system: { kind: 'XRAY_FAIL', tracking_code: 'INV-001', style_name: style, version, errors: codes.map((code) => ({ code, message: `${code} ${version}` })) },
  ...extra,
});

// Rule sama → satu baris, detail terbaru; rule yang hanya ada di upload lama tetap tampil.
let g = groupQcAlerts([alert('n3', 'Regular', '1.2', ['A', 'B']), alert('n2', 'regular', '1.1', ['A', 'A']), alert('n1', 'Regular', '1.0', ['A', 'C'])]);
assert.equal(g.length, 1);
assert.deepEqual(g[0].notes.map((n) => n.id), ['n3', 'n2', 'n1']);
assert.deepEqual(g[0].rules.map((r) => [r.rule, r.version, r.count]), [['A', '1.2', 3], ['B', '1.2', 1], ['C', '1.0', 1]]);

// Style, kode font, dan status selesai yang berbeda tidak digabung; catatan manual utuh.
g = groupQcAlerts([
  alert('a', 'Regular', '1', ['A']),
  alert('b', 'Bold', '1', ['A']),
  alert('c', 'Regular', '1', ['A'], { resolved: true }),
  alert('d', 'Regular', '1', ['A'], { font_id: 'f2' }),
  { id: 'e', type: 'QC_ALERT', body: 'x', system: null },
  { id: 'f', type: 'QC_ALERT', body: 'x', system: null },
], (id) => (id === 'f2' ? 'INV-002' : 'INV-001'));
assert.equal(g.length, 6);
assert.equal(g[4].rules, null);

// Font yang sudah dihapus (font_id null) memakai kode dari alert.
assert.equal(groupQcAlerts([alert('a', 'R', '1', ['A']), alert('b', 'R', '1', ['A'], { font_id: null })], () => 'INV-001').length, 1);

// Penghitung sidebar/Control Room: hanya alert terbuka, digabung, urutan masukan tidak berpengaruh.
const at = (d) => ({ created_at: `2026-12-0${d}T00:00:00Z` });
const open = openQcAlerts(
  [alert('old', 'Regular', '1.0', ['A'], at(1)), alert('new', 'Regular', '1.1', ['A'], at(2)), alert('done', 'Bold', '1', ['A'], { ...at(3), resolved: true }), { id: 'h', type: 'HANDOVER', ...at(4) }],
  [{ id: 'f1', tracking_code: 'INV-001' }],
);
assert.deepEqual(open.map((x) => x.note.id), ['new']);

// Readiness & Checklist Paket memakai hitungan yang sama.
const { analyzeReadiness } = await import('../src/services/readinessService.js');
const { bundleSignals } = await import('../src/services/releaseKitService.js');
const font = { id: 'f1', tracking_code: 'INV-001', name: 'A', styles: [] };
const many = [alert('1', 'Regular', '1.0', ['A'], at(1)), alert('2', 'Regular', '1.1', ['A'], at(2)), alert('3', 'Bold', '1.0', ['A'], at(1)), alert('4', 'Regular', '1.0', ['A'], { ...at(1), font_id: 'f2' })];
assert.equal(analyzeReadiness({ fonts: [font], notes: many })[0].steps.find((s) => s.code === 'QC_ALERTS').params.n, 2);
assert.equal(bundleSignals(font, { notes: many }).qc_passed.params.n, 2);

const list = Array.from({ length: 10 }, (_, i) => `x (U+00C${i.toString(16).toUpperCase()})`).join(', ');
const s = splitUnicodeDetail(`MISSING: ${list}`);
assert.equal(s.hidden, 4);
assert.ok(s.head.endsWith('(U+00C5)'));
assert.equal(s.head + s.tail, `MISSING: ${list}`);
assert.equal(splitUnicodeDetail('A (U+0041)').hidden, 0);

console.log('Alert QC OK — deduplikasi & collapse Unicode.');
