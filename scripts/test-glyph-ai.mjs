/**
 * Uji pembaca glyph kedua (server/readGlyphs.js + src/services/glyphAi.js) TANPA memanggil Anthropic:
 * model & Supabase diganti tiruan. Jalankan: npm run check:glyphai
 */
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { errorReason } from '../server/generateCopy.js';
import { handleReadGlyphs, MAX_BODY_BYTES } from '../server/readGlyphs.js';
import { applyReading, cleanAnswers, pageContext, PAGE_GLYPHS, pagesOf } from '../src/services/glyphAi.js';
import { confusedEth } from '../src/services/glyphGuide.js';

// --- Endpoint -------------------------------------------------------------
const image = `iVBORw0KGgo${'A'.repeat(40)}`;
const body = { image, count: 3, sections: [{ from: 1, to: 99, label: 'x'.repeat(500), printed_characters: 'AB' }] };
const req = (extra = {}) => ({ method: 'POST', body: JSON.stringify(body), headers: {}, ...extra });
const never = async () => assert.fail('model tidak boleh dipanggil');
const sb = { ANTHROPIC_API_KEY: 'test-key', VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' };
const auth = { headers: { authorization: 'Bearer t' } };
const supabase = (role, { user = true, table = true } = {}) => async (url) =>
  url.includes('/auth/v1/user') ? { ok: user, json: async () => ({ id: 'u1' }) } : { ok: table, json: async () => (role ? [{ role }] : []) };
const status = async (...a) => {
  const r = await handleReadGlyphs(...a);
  return [r.status, r.json.error];
};

assert.deepEqual(await status({ method: 'GET', headers: {} }, sb), [405, 'METHOD_NOT_ALLOWED']);
assert.deepEqual(await status(req({ body: '{' }), sb), [400, 'INVALID_JSON']);
assert.deepEqual(await status(req({ body: 'x'.repeat(MAX_BODY_BYTES + 1) }), sb), [413, 'PAYLOAD_TOO_LARGE']);
assert.deepEqual(await status(req({ body: { ...body, image: 'PHN2Zz4=' } }), sb), [400, 'INVALID_IMAGE'], 'hanya PNG');
assert.deepEqual(await status(req({ body: { ...body, count: PAGE_GLYPHS + 1 } }), sb), [400, 'INVALID_COUNT']);
assert.deepEqual(await status(req(), {}, { callModel: never }), [503, 'NOT_CONFIGURED']);
assert.deepEqual(await status(req(), sb, { callModel: never }), [401, 'AUTH_REQUIRED']);
assert.deepEqual(await status(req(), { ANTHROPIC_API_KEY: 'k', NODE_ENV: 'production' }, { callModel: never }), [503, 'AUTH_NOT_CONFIGURED']);
assert.deepEqual(await status(req(auth), sb, { callModel: never, fetchImpl: supabase('admin', { user: false }) }), [401, 'AUTH_INVALID']);
assert.deepEqual(await status(req(auth), sb, { callModel: never, fetchImpl: supabase(null) }), [403, 'ROLE_FORBIDDEN']);
assert.deepEqual(await status(req(auth), sb, { callModel: never, fetchImpl: supabase('admin', { table: false }) }), [503, 'AUTH_UNAVAILABLE']);

let seen = null;
const model = async (page, opts) => {
  seen = { page, opts };
  return { ok: true, model: 'm', glyphs: [{ cell: 1, text: 'ß', sure: true }, { cell: 1, text: 'B', sure: true }, { cell: 9, text: 'x', sure: true }] };
};
let r = await handleReadGlyphs(req(auth), sb, { callModel: model, fetchImpl: supabase('font_designer') });
assert.deepEqual(r, { status: 200, json: { glyphs: [{ cell: 1, text: 'ß', sure: true }], model: 'm' } });
assert.equal(seen.opts.apiKey, 'test-key');
assert.deepEqual([seen.page.sections[0].to, seen.page.sections[0].label.length], [3, 80], 'input dibatasi ulang');
await handleReadGlyphs(req(auth), { ...sb, GLYPH_AI_MODEL: 'lain' }, { callModel: model, fetchImpl: supabase('admin') });
assert.equal(seen.opts.model, 'lain');
assert.equal(errorReason(new Anthropic.BadRequestError(400, { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, undefined, new Headers())), 'API_NO_CREDIT');
assert.equal(errorReason(new Anthropic.BadRequestError(400, { type: 'error', error: { type: 'invalid_request_error', message: 'x' } }, undefined, new Headers())), 'API_BAD_REQUEST');
const log = console.error;
console.error = () => {};
const limited = new Anthropic.RateLimitError(429, { type: 'error', error: { type: 'rate_limit_error', message: 'x' } }, 'x', new Headers());
assert.deepEqual(await status(req(auth), sb, { fetchImpl: supabase('admin'), callModel: async () => { throw limited; } }), [502, 'API_RATE_LIMIT']);
console.error = log;
assert.deepEqual(await status(req(auth), sb, { fetchImpl: supabase('admin'), callModel: async () => ({ ok: false, reason: 'REFUSAL' }) }), [502, 'REFUSAL']);

// --- Jawaban model --------------------------------------------------------
assert.deepEqual(cleanAnswers([{ cell: 1, text: 'Z\u030c', sure: true }, { cell: 2, text: '\u25cc\u0301' }, { cell: 3, text: 'a b' }, { cell: 4, text: '' }], 4).map((a) => [a.cell, a.text]), [[1, 'Ž'], [2, '\u0301']]);
assert.deepEqual(cleanAnswers(null, 4), []);

// --- Penggabungan ---------------------------------------------------------
const build = (parts) => ({
  h: 100,
  cut: 0,
  names: parts.flatMap((p) => p.names),
  sections: parts.map((p) => ({ label: p.label, count: p.names.length, read: p.names, ...(p.missing && { missing: p.missing }) })),
  kinds: parts.map((p) => ({ label: p.label, kind: p.kind, suffix: '.alt', expect: p.expect ?? [] })),
  doubt: parts.flatMap((p, section) => (p.exact ? [] : p.names.map((_, at) => ({ section, at })))),
});
const say = (...texts) => [texts.map((t, i) => ({ cell: i + 1, text: t.replace('?', ''), sure: !t.endsWith('?') }))];
const names = (parts, answers) => applyReading(build(parts), answers).names;

const multi = { label: 'International', kind: 'multi' };
assert.deepEqual(names([{ label: 'A–Z', kind: null, exact: true, names: ['A', 'B'] }, { ...multi, names: ['ø', 'ō', 'Ŧ'] }], say('ß', 'đ', 'Z')), ['A', 'B', 'ß', 'đ', 'Z'], 'bagian yang pasti tidak disentuh');
assert.deepEqual(names([{ ...multi, names: ['ø', ''] }], say('ß?', 'ł?')), ['ø', 'ł'], 'jawaban ragu hanya mengisi yang kosong');
assert.deepEqual(names([{ ...multi, names: ['Ð', 'x'] }], say('Đ', 'Đ')), ['Ð', 'Ð']);
assert.deepEqual(names([{ ...multi, names: ['ł', 'ß'] }], say('fi', 'ß')), ['ł', 'ß'], 'dua huruf di luar ligatur = potongan keliru');
assert.deepEqual(names([{ ...multi, names: ['ø'] }], [null]), ['ø'], 'halaman gagal → bacaan lokal');
assert.deepEqual(names([{ label: '', kind: 'mixed', names: ['F_F', 'E.alt', 'B.alt', 'D.alt'] }], say('FR', 'E', 'E', '')), ['F_R', 'E.alt', 'E.alt2', 'D.alt']);
const punct = applyReading(build([{ label: 'Punct', kind: 'punct', names: ['—', '×', '|'], missing: ['=', '≠'], expect: ['—', '=', '≠'] }]), say('–', '≠', '|'));
assert.deepEqual([punct.names, punct.sections[0].missing, punct.changed], [['—', '≠', '|'], ['='], 1], 'garis kembar mengikuti posisi; yang kurang dihitung ulang');

const many = build([{ ...multi, names: Array(PAGE_GLYPHS + 2).fill('') }, { label: 'Liga', kind: 'liga', names: ['', ''] }]);
const pages = pagesOf(many.doubt);
assert.deepEqual(pages.map((p) => p.length), [PAGE_GLYPHS, 4]);
assert.deepEqual(pageContext(pages[1], many.kinds).map((s) => [s.from, s.to, s.label]), [[1, 2, 'International'], [3, 4, 'Liga']]);
assert.deepEqual(applyReading(many, [null, say('a', 'b', 'fi', 'fl')[0]]).names.slice(-4), ['a', 'b', 'f_i', 'f_l']);

assert.equal(confusedEth({ sets: [{ missing: ['ð'] }], sections: [{ read: ['đ'] }] }), true);
assert.equal(confusedEth({ sets: [{ missing: ['ð'] }], sections: [{}] }), false);
console.log('Glyph AI OK — endpoint, otorisasi, sanitasi, dan penggabungan bacaan lolos.');
