/** Uji key/URL, validasi isi, koreksi metrik & deteksi salinan usang file font. Jalankan: npm run check:fonts */
import assert from 'node:assert/strict';
import { THUMB_METRICS, binaryKeyOf, catalogFontUrl, checkFontBuffer, isStaleCopy, specimenMetrics, splitBinaryKey } from '../src/lib/fontBinary.js';

// Key ⇄ URL
const key = 'font_a1:sty_b2';
const url = catalogFontUrl({ binary_key: key, latest_release_id: 'r1' });
assert.equal(url, 'foundry-font:font_a1%3Asty_b2?v=r1');
assert.equal(binaryKeyOf(url), key);
assert.equal(binaryKeyOf('https://x.test/a.otf'), null);
assert.equal(catalogFontUrl({ binary_key: null }), null);
for (const bad of ['foundry-font:', 'foundry-font:?v=1', 'foundry-font:%E0%A4%A?v=1']) assert.throws(() => binaryKeyOf(bad), { reason: 'INVALID_KEY' });
assert.deepEqual(splitBinaryKey(key), { fontId: 'font_a1', styleId: 'sty_b2' });
for (const bad of ['font_a1', 'font_a1:', ':sty', 'a:b:c', 'font_a1%3Asty_b2', null]) assert.equal(splitBinaryKey(bad), null);

// Isi file
const buf = (s) => new TextEncoder().encode(s).buffer;
assert.equal(checkFontBuffer(null), 'EMPTY_FILE');
assert.equal(checkFontBuffer(new ArrayBuffer(0)), 'EMPTY_FILE');
assert.equal(checkFontBuffer(new ArrayBuffer(64)), 'NOT_A_FONT');
assert.equal(checkFontBuffer(buf('{"statusCode":"404"}')), 'NOT_A_FONT');
assert.equal(checkFontBuffer(buf('OTTO........')), null);
assert.equal(checkFontBuffer(buf('\x00\x01\x00\x00........')), null);

// Metrik: nilai INV-121 dikoreksi memakai hhea; font normal tidak disentuh.
assert.deepEqual(specimenMetrics({ upm: 1000, win_ascent: 59624, win_descent: 0, ascender: 750, descender: -250 }), { ascentOverride: '75%', descentOverride: '25%', lineGapOverride: '0%' });
assert.deepEqual(specimenMetrics({ upm: 1000, win_ascent: 59624, win_descent: 0, ascender: 32000, descender: 0 }), THUMB_METRICS);
assert.deepEqual(specimenMetrics({ upm: 1000, win_ascent: 750, win_descent: 250, ascender: 900, descender: -500 }), {});
assert.deepEqual(specimenMetrics(undefined), {});

// Salinan usang
const b = new ArrayBuffer(100);
assert.equal(isStaleCopy({ buffer: b }, []), false);
assert.equal(isStaleCopy({ buffer: b }, [{ id: 'r1', file_size: '100' }]), false);
assert.equal(isStaleCopy({ buffer: b }, [{ id: 'r1', file_size: 101 }]), true);
assert.equal(isStaleCopy({ buffer: b }, [{ id: 'r2', file_size: 100 }, { id: 'r1', file_size: 100 }]), true);
assert.equal(isStaleCopy({ buffer: b, releaseId: 'r2' }, [{ id: 'r2', file_size: 100 }, { id: 'r1', file_size: 100 }]), false);
assert.equal(isStaleCopy({ buffer: b, releaseId: 'r1' }, [{ id: 'r2', file_size: 100 }]), true);

console.log('File font OK — key/URL, validasi isi, metrik, salinan usang.');
