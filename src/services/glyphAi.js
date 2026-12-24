/**
 * Pembaca kedua: Claude melihat gambar tiap glyph (lewat `POST /api/read-glyphs`).
 * Logika murni — tanpa browser/jaringan — dipakai klien, server, dan `scripts/test-glyph-ai.mjs`.
 *
 * Detector lokal tetap memotong & menghitung glyph; Claude hanya memberi nama potongan yang belum pasti.
 */
/** Glyph per gambar: cukup besar untuk membedakan aksen, dan satu permintaan selesai jauh di bawah batas waktu. */
export const PAGE_COLUMNS = 8;
export const PAGE_GLYPHS = 64;
export const MAX_PAGES = 10;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_LABEL = 80;
const MAX_EXPECT = 200;

const one = (text) => [...text].length === 1;
/** Bentuk yang sama saja bila dilihat sendirian: posisi & label lembar (pembaca lokal) lebih tahu. */
const TWINS = ['-–—−¯_', '.·•˙', '°˚', "'’´,‚", '`‘', '^ˆ', '~˜', '"”„˝', 'ÐĐ', '∑Σ', '∏Π'];
const twins = (a, b) => TWINS.some((g) => g.includes(a) && g.includes(b));
/** Đ dan Ð digambar sama persis; Ð yang dipakai set Latin-1. */
const PREFERRED = { Đ: 'Ð' };

/** `doubt` satu lembar → halaman berisi maksimal PAGE_GLYPHS glyph. */
export function pagesOf(doubt) {
  const pages = [];
  for (let i = 0; i < doubt.length; i += PAGE_GLYPHS) pages.push(doubt.slice(i, i + PAGE_GLYPHS));
  return pages;
}

/** Keterangan satu halaman untuk Claude: bagian mana memuat nomor berapa, dan isi yang tertulis di labelnya. */
export function pageContext(page, kinds) {
  const out = [];
  page.forEach(({ section }, i) => {
    const last = out.at(-1);
    if (last?.section === section) last.to = i + 1;
    else out.push({ section, from: i + 1, to: i + 1 });
  });
  return out.map(({ section, from, to }) => ({ from, to, label: kinds[section].label, printed_characters: kinds[section].expect.join('') }));
}

/** Input dari browser tidak dipercaya: ukuran, jenis, dan rentang dibatasi ulang di server. */
export function sanitizePage(body) {
  const image = typeof body?.image === 'string' ? body.image : '';
  const count = Number(body?.count);
  if (!/^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(image)) return { error: 'INVALID_IMAGE' };
  if (image.length * 0.75 > MAX_IMAGE_BYTES) return { error: 'PAYLOAD_TOO_LARGE' };
  if (!Number.isInteger(count) || count < 1 || count > PAGE_GLYPHS) return { error: 'INVALID_COUNT' };
  const cell = (n) => Math.min(count, Math.max(1, Math.trunc(Number(n)) || 1));
  const sections = (Array.isArray(body.sections) ? body.sections : []).slice(0, PAGE_GLYPHS).map((s) => ({
    from: cell(s?.from),
    to: cell(s?.to),
    label: String(s?.label ?? '').slice(0, MAX_LABEL),
    printed_characters: String(s?.printed_characters ?? '').slice(0, MAX_EXPECT),
  }));
  return { page: { image, count, sections } };
}

/** Keluaran model → [{ cell, text, sure }]; nomor di luar halaman, ganda, atau teks tak wajar dibuang. */
export function cleanAnswers(glyphs, count) {
  const seen = new Set();
  return (Array.isArray(glyphs) ? glyphs : []).flatMap((g) => {
    const text = String(g?.text ?? '').normalize('NFC').replaceAll('\u25cc', '').trim();
    if (!Number.isInteger(g?.cell) || g.cell < 1 || g.cell > count || seen.has(g.cell)) return [];
    seen.add(g.cell);
    return !text || [...text].length > 4 || /[\s\p{C}]/u.test(text) ? [] : [{ cell: g.cell, text, sure: g.sure === true }];
  });
}

/** Teks yang dilihat Claude → nama glyph sesuai jenis bagiannya, atau '' bila tidak masuk akal di sana. */
function nameFor(text, { kind, suffix }, used) {
  if (one(text)) {
    if (kind !== 'alt' && kind !== 'mixed') return PREFERRED[text] ?? text;
    const n = (used.get(text) ?? 0) + 1;
    used.set(text, n);
    return `${text}${suffix}${n > 1 ? `${/\d$/.test(suffix) ? '.' : ''}${n}` : ''}`;
  }
  // Di luar bagian ligatur, beberapa huruf dalam satu potongan berarti potongannya yang keliru.
  return kind === 'liga' || kind === 'mixed' || (!kind && /^ff?[il]$/.test(text)) ? [...text].join('_') : '';
}
const baseOf = (name) => (one(name) ? name : name.replace(/\..*$/, ''));

/**
 * Gabungkan bacaan Claude ke hasil lembar. Yang yakin menimpa bacaan bentuk; yang ragu hanya mengisi yang kosong.
 * @param answers per halaman: [{ cell, text, sure }] atau null bila halaman itu gagal
 * @returns lembar baru ({ names, sections, … }) + `changed` = jumlah nama yang berubah
 */
export function applyReading(sheet, answers) {
  const names = sheet.sections.map(() => null);
  let offset = 0;
  const starts = sheet.sections.map((s) => (offset += s.count) - s.count);
  const local = (g) => sheet.names[starts[g.section] + g.at];
  const picked = pagesOf(sheet.doubt).flatMap((page, p) => page.map((g, i) => ({ g, hit: answers[p]?.find((a) => a.cell === i + 1) })));
  const used = new Map(sheet.sections.map((_, i) => [i, new Map()]));
  let changed = 0;
  for (const { g, hit } of picked) {
    const kind = sheet.kinds[g.section];
    const before = local(g);
    const keep = !hit || (before && (!hit.sure || (one(hit.text) && twins(hit.text, before))));
    // Varian dinomori ulang (`a.alt`, `a.alt2`), termasuk yang memakai bacaan lama.
    const text = keep ? (kind.kind === 'alt' || kind.kind === 'mixed') && before.includes('.') ? baseOf(before) : null : hit.text;
    const name = (text && nameFor(text, kind, used.get(g.section))) || before;
    names[g.section] ??= sheet.names.slice(starts[g.section], starts[g.section] + sheet.sections[g.section].count);
    names[g.section][g.at] = name;
    if (name !== before) changed += 1;
  }
  const sections = sheet.sections.map((s, i) => {
    if (!names[i]) return s;
    const { missing: _old, ...rest } = s;
    const missing = sheet.kinds[i].expect.filter((c) => !names[i].includes(c));
    return { ...rest, ...(names[i].some(Boolean) && { read: names[i] }), ...(missing.length && { missing }) };
  });
  return { ...sheet, names: sections.flatMap((s, i) => names[i] ?? sheet.names.slice(starts[i], starts[i] + s.count)), sections, changed };
}
