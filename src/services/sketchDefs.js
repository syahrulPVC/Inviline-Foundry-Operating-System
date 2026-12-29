/**
 * Sketch Detector v1 — logika murni (tanpa browser/Supabase), diuji oleh
 * `scripts/test-sketch-detector.mjs`. Satu artboard = satu glyph.
 *
 * Aturan tier berasal dari `public.font_guidelines_rules`; di sini hanya definisi isi set.
 */
import standards from '../data/glyphStandards.json' with { type: 'json' };
import { PUNCT_CHARS } from './glyphReader.js';
import { headAt, isFrame, matchCaptions, splitTouching } from './sheetLayout.js';

export const TIERS = ['lite', 'standard', 'pro', 'extended'];
export const SUBMISSION_FLAGS = ['BELOW_MIN', 'TIER_UPGRADE_BLOCKED_MISSING_SET'];
export const SUBMISSION_STATUS = ['draft', 'pending_approval', 'needs_revision', 'approved', 'promoted', 'hold_internal'];
/** Tahap modul review → rute `#/review/<id|->/<view>`. */
export const REVIEW_VIEWS = ['queue', 'triage', 'decision', 'files'];
export const REVIEW_DECISIONS = ['approve', 'request_revision', 'override_tier', 'hold', 'reopen'];
/** Status yang masih boleh diubah / dihapus designer pemiliknya. */
export const DESIGNER_EDITABLE = ['draft', 'needs_revision', 'pending_approval'];
/** Edit & hapus: designer selama belum diputuskan, Lead/Admin sampai setoran jadi font. */
export const canEditSubmission = (status, lead) => (lead ? status !== 'promoted' : DESIGNER_EDITABLE.includes(status));
/** OK = lengkap, PARTIAL = sebagian, MISSING = tidak ada, MANUAL = tak bisa dideteksi dari nama → dicek Lead. */
export const SET_STATUS = ['OK', 'PARTIAL', 'MISSING', 'MANUAL'];
/** Set yang menahan kenaikan tier bila kurang. Set wajib lain hanya dilaporkan ke reviewer. */
export const GATING_SETS = ['latin1_supplement', 'latin_extended', 'calt_or_ss'];

export const SOURCE_EXT = ['.ai'];
export const ARTBOARD_EXT = ['.svg', '.png'];
export const NAMES_EXT = ['.txt'];
export const FONT_EXT = ['.otf', '.ttf', '.woff', '.woff2'];
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_ARTBOARDS = 1500;

/** Kode error detector/setoran → kunci i18n `submissions.err_<code>`. */
export const SUBMISSION_ERRORS = [
  'AI_PARSE_FAILED', 'NO_ARTBOARDS', 'FONT_FILE', 'FILE_TYPE', 'FILE_TOO_LARGE', 'TOO_MANY', 'MULTIPLE_AI', 'NO_RULES',
  'REDETECT_NAMES', 'RULE_ORDER', 'DEMO_RANGE', 'NO_AI', 'NOT_CONFIGURED', 'NO_SESSION', 'POLICY', 'CONFLICT', 'NETWORK', 'UNKNOWN',
];
export const submissionError = (code, params, cause) => Object.assign(new Error(code), { code, params, cause });

export const extOf = (name) => (String(name).match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();

// ---------------------------------------------------------------------------
// Isi set
// ---------------------------------------------------------------------------
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i));
const ASCII_CORE = [...range(65, 90), ...range(97, 122), ...range(48, 57)];
const LATIN1 = range(0xc0, 0xff).filter((c) => !'×÷'.includes(c));
// Latin Extended-A tanpa karakter usang/kompatibilitas (Ĳ ĳ ĸ Ŀ ŀ ŉ ſ).
const LATIN_EXT = range(0x100, 0x17e).filter((c) => !'ĲĳĸĿŀŉ'.includes(c));

const chars = (label, list) => ({ label, chars: [...list] });
/** Cukup `min` glyph dengan salah satu sufiks (mis. `a.ss01`). */
const suffix = (label, re, min = 1) => ({ label, suffix: re, min });

/** `label` netral bahasa (istilah teknis). Set tanpa definisi di sini → MANUAL. */
export const SET_DEFS = {
  ascii_core: chars('ASCII core · A–Z a–z 0–9', ASCII_CORE),
  punct_core: chars('Punctuation core', '.,:;!?\'"-()/&@#'),
  brackets_core: chars('Brackets', '()[]{}<>'),
  latin1_supplement: chars('Latin-1 Supplement', LATIN1),
  latin_extended: chars('Latin Extended-A', LATIN_EXT),
  myfonts_minimum: chars('MyFonts minimum', standards.foundryMinimum.chars),
  currency_core: chars('Currency core', '$€£¥¢'),
  currency_extended: chars('Currency extended', '$€£¥¢₩₹₽₺₿'),
  math_core: chars('Math core', '+−×÷=≠≤≥±≈∞√∂∑∏∫'),
  box_drawing_basic: chars('Box drawing', '─│┌┐└┘├┤┬┴┼'),
  liga_basic: { label: 'Basic ligatures (fi, fl)', ligatures: ['fi', 'fl'] },
  calt_or_ss: suffix('Contextual alternates / stylistic sets', /\.(calt|ss\d\d)\b/),
  calt_basic: suffix('Contextual alternates', /\.calt\b/),
  alt: suffix('Alternates', /\.(alt|salt)\d*\b/),
  ss01: suffix('Stylistic set 01', /\.ss01\b/),
  ss02: suffix('Stylistic set 02', /\.ss02\b/),
  ss03: suffix('Stylistic set 03', /\.ss03\b/),
  swash_sets: suffix('Swashes', /\.(swsh|swash)\d*\b/),
  contextual_tails: suffix('Contextual tails', /\.(fina|tail)\d*\b/),
  tabular_nums: suffix('Tabular figures', /\.(tnum|tf)\b/, 10),
  small_caps: suffix('Small caps', /\.(smcp|sc)\b/, 26),
  zero_slash: suffix('Slashed zero', /^(zero|0)\.(zero|slash)/),
};
const LABELS = {
  promo_symbols: 'Promo symbols', prog_ligatures: 'Programming ligatures', full_technical: 'Full technical set',
  core_slots: 'Core icon slots', tags_alias: 'Tags & aliases', weight_consistency: 'Weight consistency', outline_solid_pair: 'Outline / solid pairs',
  multi_state: 'Multi-state icons', semantic_sets: 'Semantic sets', extended_pack: 'Extended pack', full_sprite_spec: 'Full sprite spec',
  sans_serif: 'Sans Serif', slab_serif: 'Slab Serif', market_eu_uk: 'Market EU / UK', market_id_uk: 'Market ID / UK', global_ui: 'Global UI',
};
const pretty = (id) => String(id).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
/** Label tampilan untuk kode set / kategori / market dari database. */
export const labelOf = (id) => SET_DEFS[id]?.label ?? LABELS[id] ?? pretty(id);

// ---------------------------------------------------------------------------
// Nama artboard → karakter
// ---------------------------------------------------------------------------
const NAMED = {
  space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'", parenleft: '(', parenright: ')',
  asterisk: '*', plus: '+', comma: ',', hyphen: '-', period: '.', slash: '/', colon: ':', semicolon: ';', less: '<', equal: '=', greater: '>',
  question: '?', at: '@', bracketleft: '[', backslash: '\\', bracketright: ']', asciicircum: '^', underscore: '_', grave: '`', braceleft: '{', bar: '|',
  braceright: '}', asciitilde: '~', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  AE: 'Æ', ae: 'æ', germandbls: 'ß', Eth: 'Ð', eth: 'ð', Thorn: 'Þ', thorn: 'þ', Oslash: 'Ø', oslash: 'ø', OE: 'Œ', oe: 'œ', Lslash: 'Ł', lslash: 'ł',
  Dcroat: 'Đ', dcroat: 'đ', Hbar: 'Ħ', hbar: 'ħ', Tbar: 'Ŧ', tbar: 'ŧ', Eng: 'Ŋ', eng: 'ŋ', dotlessi: 'ı', Idotaccent: 'İ',
  cent: '¢', sterling: '£', yen: '¥', Euro: '€', euro: '€', won: '₩', rupeeIndian: '₹', indianrupee: '₹', ruble: '₽', liraTurkish: '₺', bitcoin: '₿',
  minus: '−', multiply: '×', divide: '÷', notequal: '≠', lessequal: '≤', greaterequal: '≥', plusminus: '±', approxequal: '≈', infinity: '∞',
  onesuperior: '¹', twosuperior: '²', threesuperior: '³', ordfeminine: 'ª', ordmasculine: 'º', endash: '–', emdash: '—', bullet: '•', ellipsis: '…',
  quoteleft: '‘', quoteright: '’', quotesinglbase: '‚', quotedblleft: '“', quotedblright: '”', quotedblbase: '„', guilsinglleft: '‹', guilsinglright: '›',
  guillemotleft: '«', guillemotright: '»', questiondown: '¿', exclamdown: '¡', copyright: '©', registered: '®', section: '§', degree: '°', dagger: '†',
  radical: '√', partialdiff: '∂', summation: '∑', product: '∏', integral: '∫',
};
const ACCENTS = {
  grave: '\u0300', acute: '\u0301', circumflex: '\u0302', tilde: '\u0303', macron: '\u0304', breve: '\u0306', dotaccent: '\u0307', dieresis: '\u0308',
  ring: '\u030a', hungarumlaut: '\u030b', caron: '\u030c', cedilla: '\u0327', ogonek: '\u0328', commaaccent: '\u0327',
};
const ACCENT_RE = new RegExp(`^([A-Za-z])(${Object.keys(ACCENTS).join('|')})$`);

function charOf(base) {
  if ([...base].length === 1) return base;
  if (Object.hasOwn(NAMED, base)) return NAMED[base];
  const hex = base.match(/^(?:uni|U\+)([0-9A-Fa-f]{4})$/) ?? base.match(/^u([0-9A-Fa-f]{4,6})$/);
  if (hex) {
    const cp = parseInt(hex[1], 16);
    return cp > 0 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff) ? String.fromCodePoint(cp) : null;
  }
  const acc = base.match(ACCENT_RE);
  if (acc) {
    const c = `${acc[1]}${ACCENTS[acc[2]]}`.normalize('NFC');
    return [...c].length === 1 ? c : null;
  }
  return null;
}

const NAME_OF = new Map(Object.entries(NAMED).map(([name, ch]) => [ch, name]).reverse());
const ACCENT_OF = new Map(Object.entries(ACCENTS).map(([name, mark]) => [mark, name]).reverse());
/** Karakter / ligatur → nama ekspor yang dikenali `parseGlyphName` (`Aacute`, `Thorn`, `uni2500`, `f_i`). */
export function glyphNameOf(ch) {
  const cs = [...ch];
  if (cs.length > 1) return cs.join('_');
  if (/^[A-Za-z]$/.test(ch)) return ch;
  if (NAME_OF.has(ch)) return NAME_OF.get(ch);
  const [base, mark, ...rest] = [...ch.normalize('NFD')];
  if (ACCENT_OF.has(mark) && !rest.length) return base + ('GKLNRgklnr'.includes(base) && mark === '\u0327' ? 'commaaccent' : ACCENT_OF.get(mark));
  return `uni${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
}

function parseWhole(name) {
  const dot = name.indexOf('.', 1);
  const base = dot > 0 ? name.slice(0, dot) : name;
  const tail = dot > 0 ? name.slice(dot) : '';
  const single = charOf(base);
  if (single) return { char: tail ? null : single, liga: null, name: base + tail };
  if (/^f{1,2}[il]$/.test(base)) return { char: null, liga: base, name: base + tail };
  const parts = base.split('_');
  if (parts.length > 1) {
    const cs = parts.map(charOf);
    if (cs.every(Boolean)) return { char: null, liga: cs.join(''), name: base + tail };
  }
  return null;
}

/**
 * Nama artboard/file → { char, liga, name } atau null bila tidak dikenali. Menerima nama glyph
 * AGL (`Aacute`), `uni00C1`, karakter langsung, ligatur `f_i`, sufiks fitur `a.ss01`, dan prefix
 * dokumen dari ekspor Illustrator (`Leminew_Aacute`). Nomor urut (`Artboard 1`) tidak dianggap angka.
 */
export function parseGlyphName(raw, { numbered = false } = {}) {
  const name = String(raw ?? '').normalize('NFC').trim().replace(/@\d+(\.\d+)?x$/i, '');
  if (!name || (numbered && /^\d$/.test(name))) return null;
  const whole = parseWhole(name);
  if (whole) return whole;
  let rest = name;
  for (;;) {
    const cut = rest.search(/[-_ ]/);
    if (cut < 0) return null;
    rest = rest.slice(cut + 1);
    if (!rest) return null;
    if (/^\d$/.test(rest)) return null;
    const hit = parseWhole(rest);
    if (hit) return hit;
  }
}

/** Daftar nama → indeks karakter, ligatur & nama bersufiks. */
export function indexNames(names) {
  const numbered = names.some((n) => /^\d{2,}$/.test(String(n ?? '').trim()));
  const out = { chars: new Set(), ligas: new Set(), names: new Set(), recognized: 0 };
  for (const n of names) {
    const g = parseGlyphName(n, { numbered });
    if (!g) continue;
    out.recognized += 1;
    if (g.char) out.chars.add(g.char);
    if (g.liga) out.ligas.add(g.liga);
    if (/[\ufb01\ufb02]/.test(g.char ?? '')) out.ligas.add(g.char.normalize('NFKD'));
    out.names.add(g.name);
  }
  return out;
}

/** Status satu set terhadap indeks nama. */
export function checkSet(id, index) {
  const def = SET_DEFS[id];
  if (!def) return { id, status: 'MANUAL', found: 0, total: 0, missing: [] };
  if (def.suffix) {
    const found = [...index.names].filter((n) => def.suffix.test(n)).length;
    return { id, status: found >= def.min ? 'OK' : found ? 'PARTIAL' : 'MISSING', found, total: def.min, missing: [] };
  }
  const need = def.chars ?? def.ligatures;
  const have = def.chars ? index.chars : index.ligas;
  const missing = need.filter((c) => !have.has(c));
  const found = need.length - missing.length;
  return { id, status: !missing.length ? 'OK' : found ? 'PARTIAL' : 'MISSING', found, total: need.length, missing };
}

/** Sufiks nama glyph yang mewakili fitur OpenType (font jadi sering memakai nama lain, mis. `A.alt1`). */
const FEATURE_NAME = { calt: '.calt', salt: '.salt', swsh: '.swsh', fina: '.fina', tnum: '.tnum', smcp: '.smcp' };

/** Status tiap set untuk font jadi: `chars` = karakter berisi, `names` = nama glyph berisi, `tags` = fitur OpenType. */
export function fontSets({ chars: have, names, tags }) {
  const index = { chars: new Set(have), ligas: new Set(), names: new Set(names) };
  for (const n of names) {
    const g = parseGlyphName(n);
    if (g?.liga) index.ligas.add(g.liga);
  }
  for (const c of have) if (/[\ufb01\ufb02]/.test(c)) index.ligas.add(c.normalize('NFKD'));
  for (const tag of tags) {
    if (tag === 'zero') index.names.add('zero.zero');
    const ext = /^ss\d\d$/.test(tag) ? `.${tag}` : FEATURE_NAME[tag];
    if (ext) for (let i = 0; i < 26; i += 1) index.names.add(`g${i}${ext}`);
  }
  return Object.fromEntries(Object.keys(SET_DEFS).map((id) => [id, checkSet(id, index).status]));
}

// ---------------------------------------------------------------------------
// Tier & flag
// ---------------------------------------------------------------------------
export const rulesFor = (rules, category) =>
  rules.filter((r) => r.category === category).sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier));

/**
 * Tentukan tier dari jumlah glyph valid & kelengkapan set.
 *  - count < batas `lite` → `BELOW_MIN`, tier null (tetap boleh dikirim ke antrean approval).
 *  - Naik tier satu per satu; berhenti bila set GATING tier itu kurang →
 *    `TIER_UPGRADE_BLOCKED_MISSING_SET` dan tier ditahan di bawahnya.
 * @param {{count: number, names: string[], rules: object[]}} input  names = nama artboard yang TIDAK kosong
 */
export function evaluateTier({ count, names, rules, targetTier = null }) {
  if (!rules.length || rules[0].tier !== 'lite') throw submissionError('NO_RULES');
  const index = indexNames(names);
  const flags = [];
  const byCount = rules.filter((r) => count >= r.min_glyphs).at(-1)?.tier ?? null;
  let detected = null;
  let blocked = null;
  if (!byCount) flags.push('BELOW_MIN');
  else {
    for (const r of rules) {
      if (count < r.min_glyphs) break;
      const missing = r.required_sets.filter((s) => GATING_SETS.includes(s) && checkSet(s, index).status !== 'OK');
      if (missing.length) {
        blocked = { tier: r.tier, sets: missing };
        flags.push('TIER_UPGRADE_BLOCKED_MISSING_SET');
        break;
      }
      detected = r.tier;
    }
  }
  const last = Math.max(TIERS.indexOf(targetTier), TIERS.indexOf(byCount), 0);
  const ids = [...new Set(rules.filter((r) => TIERS.indexOf(r.tier) <= last).flatMap((r) => r.required_sets))];
  // Tier berikutnya tertahan jumlah glyph (bila tertahan set, itu sudah dilaporkan lewat `blocked`).
  const after = byCount && !blocked ? rules[rules.findIndex((r) => r.tier === byCount) + 1] : null;
  const next = after ? { tier: after.tier, short: after.min_glyphs - count, sets: after.required_sets.filter((id) => GATING_SETS.includes(id) && checkSet(id, index).status !== 'OK') } : null;
  return { next, detected_tier: detected, tier_by_count: byCount, flags, blocked, min_lite: rules[0].min_glyphs, sets: ids.map((s) => checkSet(s, index)), recognized: index.recognized };
}

/**
 * Penguji piksel RGBA (indeks byte → berisi gambar?). Bila ada piksel transparan, alpha yang dipakai;
 * kanvas opak dibandingkan dengan warna sudut kiri-atas (latar artboard).
 */
function inkTest(data) {
  let transparent = false;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 16) { transparent = true; break; }
  return transparent
    ? (i) => data[i + 3] >= 32
    : (i) => Math.abs(data[i] - data[0]) + Math.abs(data[i + 1] - data[1]) + Math.abs(data[i + 2] - data[2]) > 48;
}

/** Apakah piksel RGBA berisi gambar? Transparan penuh atau satu warna rata = kosong. */
export function hasInk(data, minPixels = 4) {
  const on = inkTest(data);
  let ink = 0;
  for (let i = 0; i < data.length; i += 4) if (on(i) && ++ink >= minPixels) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Lembar glyph: satu artboard berisi banyak glyph, biasanya dengan label per bagian
// ---------------------------------------------------------------------------
/** Minimal glyph terpisah agar satu artboard dianggap lembar, bukan satu glyph. */
export const SHEET_MIN_GLYPHS = 20;

function unionFind() {
  const parent = [];
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  return { add: () => parent.push(parent.length) - 1, find, join: (a, b) => { parent[find(b)] = find(a); } };
}
/** Gabungan dua bentuk; `runs` ikut digabung untuk pembaca bentuk (glyphReader). */
export const mergeShapes = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), area: a.area + b.area, parts: (a.parts ?? 1) + (b.parts ?? 1), runs: [...(a.runs ?? []), ...(b.runs ?? [])] });

/** Bentuk yang saling tersambung (8 arah) di piksel RGBA (atau `mask` 1/0) → kotak { x0, y0, x1, y1, area }, tepi akhir eksklusif. */
export function findShapes(data, width, height, mask = null) {
  const on = mask ? (i) => mask[i >> 2] === 1 : inkTest(data);
  const uf = unionFind();
  const runs = [];
  let prev = [];
  for (let y = 0; y < height; y += 1) {
    const row = [];
    let p = 0;
    for (let x = 0; x < width; x += 1) {
      if (!on((y * width + x) * 4)) continue;
      const x0 = x;
      while (x < width && on((y * width + x) * 4)) x += 1;
      const run = { x0, y0: y, x1: x, y1: y + 1, area: x - x0, id: uf.add() };
      while (p < prev.length && prev[p].x1 < x0) p += 1;
      for (let q = p; q < prev.length && prev[q].x0 <= x; q += 1) uf.join(prev[q].id, run.id);
      row.push(run);
    }
    runs.push(...row);
    prev = row;
  }
  const boxes = new Map();
  for (const r of runs) {
    const root = uf.find(r.id);
    const b = boxes.get(root);
    if (!b) boxes.set(root, { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1, area: r.area, parts: 1, runs: [r] });
    else {
      b.x0 = Math.min(b.x0, r.x0);
      b.x1 = Math.max(b.x1, r.x1);
      b.y1 = Math.max(b.y1, r.y1);
      b.area += r.area;
      b.runs.push(r);
    }
  }
  return [...boxes.values()].filter((b) => b.area >= 4);
}

const SECTION_CHARS = [
  [/upper\s*case|capital|huruf besar|kapital/i, ASCII_CORE.slice(0, 26)],
  [/lower\s*case|huruf kecil/i, ASCII_CORE.slice(26, 52)],
  [/numeric|numeral|number|digit|figure|angka/i, ASCII_CORE.slice(52)],
];
const READABLE_PUNCT = new Set(PUNCT_CHARS);
/** Bagian yang glyph-nya dibaca dari bentuk (glyphReader). */
const SECTION_READ = [
  ['punct', /punct|symbol|currency|tanda baca|simbol|mata uang/i],
  ['liga', /ligatur/i],
  ['alt', /alternat|stylistic|swash|contextual|\bss\s*\d+|\bcalt\b/i],
  ['multi', /inter\s*national|multi\s*lingual|accent|diacritic|latin|aksen/i],
];
/** Label bagian alternates → sufiks nama glyph. */
function suffixOf(label) {
  const set = label.match(/(?:\bss|set)\s*0*(\d{1,2})/i);
  if (set) return `.ss${set[1].padStart(2, '0')}`;
  if (/swash/i.test(label)) return '.swsh';
  return /contextual|\bcalt\b/i.test(label) ? '.calt' : '.alt';
}
/** Label garis bantu ("Ascender 750", "X-Height") dan angka bukan judul bagian. */
const isHeading = (text) => /\p{L}{3}|^\s*ss\s*\d{1,2}\b/iu.test(text) && !/ascender|descender|x[\s-]*height|caps?[\s-]*height|base\s*line/i.test(text);
/** Judul bagian urut dari atas. Beberapa judul sebaris (Ligature … Alternate) dipisah dan diberi tepi kiri (`left`). */
export function sheetHeads(labels) {
  const split = labels.flatMap((l) => (l.items?.every((i) => isHeading(i.text)) && l.items.length > 1 ? l.items.map((i) => ({ text: i.text.trim(), y: l.y, left: i.x - 0.35 * [...i.text].length * i.size })) : [l]));
  return split.filter((l) => isHeading(l.text)).sort((a, b) => a.y - b.y || (a.left ?? 0) - (b.left ?? 0));
}

/**
 * Bagian-bagian satu glyph (titik i, aksen, `=`, `%`, `…`, `“`)? `h` = tinggi huruf besar lembar ini,
 * `near` = celah terbesar yang masih dianggap satu tanda, `tall` = tinggi terbesar tanda yang kotaknya bertumpuk.
 */
function sameGlyph(a, b, h, near, tall) {
  const overlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  if (overlap >= 0.5 * Math.min(a.x1 - a.x0, b.x1 - b.x0)) return true;
  const ha = a.y1 - a.y0;
  const hb = b.y1 - b.y0;
  // Lingkaran kedua `‰` menyentuh lingkaran pertama, sejajar di bawah.
  if (tall > 0.9 && overlap > 0 && Math.min(ha, hb) < 0.5 * h && Math.abs(a.y1 - b.y1) < 0.08 * h) return true;
  if (Math.abs(a.y0 + a.y1 - b.y0 - b.y1) > 0.1 * h) return false;
  // Dua garis pendek berurutan = `–` lalu `—`, bukan satu tanda.
  if (overlap <= 0 && a.x1 - a.x0 > 2 * ha && b.x1 - b.x0 > 2 * hb) return false;
  // Tanda kecil berdampingan sangat rapat, atau tanda sedang yang kotaknya bertumpuk atau bersentuhan (« »).
  return overlap > (tall > 0.9 ? -0.03 * h : 0) ? Math.max(ha, hb) < tall * h : -overlap <= near && Math.max(ha, hb) < 0.62 * h && Math.min(ha, hb) > 0.8 * Math.max(ha, hb);
}

/**
 * Kelompokkan bentuk pada satu lembar menjadi glyph dalam urutan baca. Nama hanya diisi bila pasti:
 * bagian huruf besar / huruf kecil / angka yang jumlahnya tepat 26 / 26 / 10. Bagian yang kurang, tanda baca &
 * multilingual dibaca oleh `reader` bila diberikan; selain itu kosong.
 * @param labels teks label bagian [{ text, y }] (y = garis dasar teks, satuan sama dengan `shapes`)
 * @param captions baris label satu karakter di bawah/atas kotak glyph (lihat splitTexts) = isi yang diharapkan
 * @param paths bentuk per path vektor, untuk memisahkan glyph yang menempel
 * @param reader { punct, multi, liga, alt, mixed }(rows, h, own, suffix) → [{ name }] sejajar dengan rows.flat();
 *   order(line, h, slots) → [{ name }] untuk urutan yang diketahui tetapi mungkin ada yang hilang
 * @returns {{ names: string[], sections: { label: string, count: number, read?: string[], missing?: string[] }[] }}
 */
export function readSheet(shapes, { width, height, labels = [], captions = [], paths = [], reader = null }) {
  // Garis pemisah & bingkai lembar bukan glyph.
  let parts = shapes.filter((s) => !(s.x1 - s.x0 > 0.5 * width && (s.y1 - s.y0 < 0.02 * height || s.y1 - s.y0 > 0.5 * height)));
  if (!parts.length) return { names: [], cut: 0, sections: [] };
  const heights = parts.map((s) => s.y1 - s.y0).sort((a, b) => a - b);
  let h = heights[Math.floor(heights.length * 0.8)];
  // Garis bantu pendek: sangat tipis dan jauh lebih panjang dari `—`.
  parts = parts.filter((s) => !(s.x1 - s.x0 > 3 * h && s.y1 - s.y0 < 0.08 * h));
  // Logo / hiasan jauh lebih tinggi dari huruf; kotak panduan metrik di samping baris.
  parts = parts.filter((s) => s.y1 - s.y0 <= 3 * h && !((s.y1 - s.y0 > 1.3 * h || s.x1 - s.x0 > 3 * h) && isFrame(s)));
  const heads = sheetHeads(labels);
  const groups = new Map();
  for (const s of parts) {
    const at = headAt(heads, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2);
    groups.set(at, [...(groups.get(at) ?? []), s]);
  }
  const found = [];
  let cut = 0; // glyph yang menyentuh tepi kiri/kanan lembar: kemungkinan terpotong artboard
  const own = new Map(); // huruf A–Z a–z lembar ini, dasar untuk membaca aksen
  const bands = [];
  for (const at of [...groups.keys()].sort((a, b) => a - b)) {
    const label = heads[at]?.text ?? '';
    // "Alternate Uppercase" / "Stylistic Set 1" adalah varian, bukan A–Z yang utama.
    const kinds = SECTION_READ.filter(([, re]) => re.test(label)).map(([kind]) => kind);
    const read = kinds.includes('liga') && kinds.includes('alt') ? 'mixed' : kinds[0];
    const variant = ['alt', 'liga', 'mixed'].includes(read);
    // Ligatur boleh tersusun dari beberapa path berdampingan, jadi tidak dipisah.
    if (paths.length && !variant) groups.set(at, groups.get(at).flatMap((s) => s.cell ? [s] : splitTouching(s, paths, h, mergeShapes, read === 'multi')));
    const rows = [];
    for (const s of groups.get(at).sort((a, b) => a.y0 - b.y0)) {
      const row = rows.at(-1);
      if (row && s.y0 - row.y1 <= 0.25 * h) {
        row.items.push(s);
        row.y1 = Math.max(row.y1, s.y1);
      } else rows.push({ y1: s.y1, items: [s] });
    }
    bands.push({ label, read, variant, rows });
  }
  // Satu baris caption milik satu baris glyph di seluruh lembar, bukan per bagian.
  const slotsOf = matchCaptions(bands.filter((b) => !b.variant).flatMap((b) => b.rows.map((r) => r.items)), captions, h);
  for (const { label, read, variant, rows } of bands) {
    const lines = [];
    const slots = new Map();
    const known = variant ? undefined : SECTION_CHARS.find(([re]) => re.test(label))?.[1];
    let count = 0;
    const gaps = []; // celah antar glyph bersebelahan
    // Huruf kecil yang rapat (m n) bukan satu tanda seperti `"`.
        const strict = known && rows.reduce((n, r) => n + joinRow(r.items, h).length, 0) < known.length;
    for (const { items } of rows) {
      const row = slotsOf.get(items);
      // Aksen glyph bersebelahan (í î) juga boleh rapat atau bertumpuk.
      const apart = strict || (row ? row.every((s) => ASCII_CORE.includes(s.char)) : read === 'multi');
      const line = apart ? joinParts(items, h, -1, 0) : joinRow(items, h, row || read === 'punct' ? 0.95 : 0.75);
      if (row) slots.set(line, row);
      for (const g of line) {
        g.cut = g.x1 >= width - 1 ? 1 : g.x0 <= 1 ? -1 : 0;
        if (g.x1 >= width || g.x0 <= 0) cut += 1;
      }
      lines.push(line);
      count += line.length;
      gaps.push(...line.slice(1).map((g, i) => ({ line, i, gap: g.x0 - line[i].x1 })));
    }
    if (slots.size) {
      found.push(...captionSections(label, read, lines, slots, { h, own, reader }));
      continue;
    }
    // Huruf yang digambar terpisah (mis. batang & lengan k): celahnya jauh lebih sempit dari jarak antar huruf.
    const extra = known ? count - known.length : 0;
    const split = extra > 0 && extra <= 3 ? gaps.sort((a, b) => a.gap - b.gap).slice(0, extra) : [];
    if (split.length && split.at(-1).gap <= 0.05 * h) {
      for (const { line, i } of split.sort((a, b) => b.i - a.i)) line.splice(i, 2, mergeShapes(line[i], line[i + 1]));
      count -= extra;
    }
    const named = known?.length === count ? known : null;
    if (named) lines.flatMap((l) => l.map((glyph) => ({ glyph, baseline: baselineOf(l) }))).forEach((g, i) => own.set(named[i], g));
    // Ada yang hilang → cocokkan bentuk dengan urutan yang diketahui, bukan menebak dari posisi.
    if (!named && known && count < known.length && reader?.order) {
      const names = readOrder(lines, known.map((char) => ({ char })), { h, own, reader });
      found.push({ label, count, lines, names, auto: true, missing: known.filter((c) => !names.includes(c)) });
      continue;
    }
    found.push({ label, count, lines, names: named ?? Array(count).fill(''), read: named ? null : read });
  }
  const flat = [...'HEITLFNMKPRBD'].find((c) => own.has(c));
  if (flat) h = own.get(flat).glyph.y1 - own.get(flat).glyph.y0;
  for (const s of found) {
    if (!reader || !s.read) continue;
    s.names = reader[s.read](s.lines, h, own, suffixOf(s.label), s.slots).map((x) => x.name);
    s.auto = true;
    if (s.slots) {
      const expect = s.slots.flat().map((c) => c.char).filter((c) => READABLE_PUNCT.has(c));
      s.missing = expect.filter((c) => !s.names.includes(c));
    }
  }
  // Di kotak template, teks ketikan atau label kecil di bawah kotak sudah menyebut namanya; label varian hanya huruf dasarnya.
  for (const s of found) {
    const variant = SECTION_READ.some(([kind, re]) => ['alt', 'liga'].includes(kind) && re.test(s.label));
    const typed = s.lines.flat().map((g) => {
      const name = g.char || g.caption;
      return name && (g.char || !variant || [...name].length > 1) ? [...name].join('_') : '';
    });
    if (!typed.some(Boolean)) continue;
    s.names = s.names.map((n, i) => typed[i] || n);
    s.missing = s.missing?.filter((c) => !s.names.includes(c));
  }
  return { names: found.flatMap((s) => s.names), cut, sections: found.map(({ label, count, auto, names, missing }) => ({ label, count, ...(auto && { read: names }), ...(missing?.length && { missing }) })) };
}
/** Baca glyph berurutan terhadap `slots` ({ char, x? }); huruf yang dikenali masuk `own`. */
function readOrder(lines, slots, { h, own, reader }) {
  const glyphs = lines.flatMap((l) => l.map((glyph) => ({ glyph, baseline: baselineOf(l) })));
  const names = reader.order(glyphs, h, slots).map((x) => x.name);
  names.forEach((n, i) => n && own.set(n, glyphs[i]));
  return names;
}
/** Bagian dengan caption: baris huruf/angka dibaca berurutan, baris lain oleh pembaca tanda baca. */
function captionSections(label, read, lines, slots, ctx) {
  const out = [];
  for (const line of lines) {
    const row = slots.get(line);
    const plain = row?.every((s) => ASCII_CORE.includes(s.char));
    if (plain) {
      const full = row.length === line.length;
      const names = full ? row.map((s) => s.char) : ctx.reader?.order ? readOrder([line], row, ctx) : Array(line.length).fill('');
      if (full) line.forEach((glyph, i) => ctx.own.set(names[i], { glyph, baseline: baselineOf(line) }));
      const missing = names.some(Boolean) ? row.map((s) => s.char).filter((c) => !names.includes(c)) : [];
      out.push({ label: `${label} (${row[0].char}–${row.at(-1).char})`.trim(), count: line.length, lines: [line], names, auto: !full && names.some(Boolean), missing });
      continue;
    }
    // Baris tanda baca berurutan dibaca bersama: satu karakter dipakai sekali di seluruhnya.
    let last = out.at(-1);
    if (!last?.read) out.push((last = { label, count: 0, lines: [], names: [], read: row ? 'punct' : (read ?? 'punct'), slots: [] }));
    last.lines.push(line);
    last.count += line.length;
    last.names.push(...line.map(() => ''));
    last.slots.push(row ?? []);
  }
  return out;
}

/** joinParts dengan celah tanda (`"`, `…`) mengikuti jarak antar glyph baris itu. */
function joinRow(items, h, tall) {
  const line = joinParts(items, h, 0.1 * h, tall);
  const space = line.slice(1).map((g, i) => g.x0 - line[i].x1).sort((a, b) => a - b)[Math.floor(line.length / 2)] ?? 0;
  return 0.4 * space > 0.1 * h ? joinParts(items, h, Math.min(0.4 * space, 0.3 * h), tall) : line;
}
/** Satukan bentuk satu baris menjadi glyph, urut dari kiri. */
function joinParts(items, h, near, tall = 0.75) {
  const uf = unionFind();
  items.forEach(uf.add);
  items.forEach((a, i) => items.forEach((b, j) => { if (j > i && !(a.cell && b.cell) && sameGlyph(a, b, h, near, tall)) uf.join(i, j); }));
  // Dua titik yang mengapit batang tipis (ï Ï): tidak menimpa batangnya, tetapi tetap satu glyph.
  items.forEach((a, i) => items.forEach((b, j) => {
    const ha = a.y1 - a.y0;
    if ((a.cell && b.cell) || b.x0 < a.x1 || b.x0 - a.x1 > 0.45 * h || ha > 0.35 * h || Math.abs(a.y0 - b.y0) > 0.05 * h || Math.abs(ha - (b.y1 - b.y0)) > 0.05 * h) return;
    const stem = items.findIndex((c) => Math.abs(c.x0 + c.x1 - a.x0 - b.x1) < 0.12 * h && c.y0 >= a.y1 && c.y1 - c.y0 > 0.4 * h);
    if (stem >= 0) {
      uf.join(stem, i);
      uf.join(stem, j);
    }
  }));
  // Tiga titik sama besar berjarak sama = `…`.
  const dots = items.map((s, i) => ({ s, i })).filter(({ s }) => !s.cell && s.y1 - s.y0 < 0.35 * h && s.x1 - s.x0 < 0.35 * h).sort((a, b) => a.s.x0 - b.s.x0);
  for (let k = 0; k + 2 < dots.length; k += 1) {
    const [a, b, c] = dots.slice(k, k + 3).map((d) => d.s);
    const gap = b.x0 - a.x1;
    const level = [a, c].every((d) => Math.abs(d.y0 - b.y0) + Math.abs(d.y1 - b.y1) + Math.abs(d.x1 - d.x0 - b.x1 + b.x0) < 0.06 * h);
    if (level && gap > 0 && gap <= 0.5 * h && Math.abs(c.x0 - b.x1 - gap) < 0.04 * h) dots.slice(k + 1, k + 3).forEach((d) => uf.join(dots[k].i, d.i));
  }
  const glyphs = new Map();
  items.forEach((s, i) => glyphs.set(uf.find(i), glyphs.has(uf.find(i)) ? mergeShapes(glyphs.get(uf.find(i)), s) : s));
  return [...glyphs.values()].sort((a, b) => a.x0 - b.x0);
}

/** Baseline baris huruf = tepi bawah yang paling umum. */
const baselineOf = (line) => line.map((g) => g.y1).sort((a, b) => a - b)[Math.floor(line.length * 0.4)];

/** Artboard SVG & PNG bernama sama = satu glyph; SVG diutamakan. */
export function dedupeArtboardFiles(files) {
  const map = new Map();
  for (const f of files) {
    const stem = f.name.slice(0, -extOf(f.name).length).replace(/@\d+(\.\d+)?x$/i, '');
    const prev = map.get(stem);
    if (!prev || (extOf(f.name) === '.svg' && extOf(prev.name) !== '.svg')) map.set(stem, f);
  }
  return [...map].map(([stem, file]) => ({ stem, file })).sort((a, b) => a.stem.localeCompare(b.stem, 'en', { numeric: true }));
}

/** Pisahkan & validasi file pilihan designer. File font final ditolak — jalurnya tetap Inspector. */
export function classifyFiles(files) {
  const out = { ai: null, artboards: [], names: null };
  for (const f of files) {
    const ext = extOf(f.name);
    if (FONT_EXT.includes(ext)) throw submissionError('FONT_FILE', { name: f.name });
    if (f.size > MAX_FILE_BYTES) throw submissionError('FILE_TOO_LARGE', { name: f.name });
    if (SOURCE_EXT.includes(ext)) {
      if (out.ai) throw submissionError('MULTIPLE_AI');
      out.ai = f;
    } else if (ARTBOARD_EXT.includes(ext)) out.artboards.push(f);
    else if (NAMES_EXT.includes(ext)) out.names = f;
    else throw submissionError('FILE_TYPE', { name: f.name });
  }
  if (out.artboards.length > MAX_ARTBOARDS) throw submissionError('TOO_MANY', { max: MAX_ARTBOARDS });
  if (!out.ai && !out.artboards.length) throw submissionError('NO_ARTBOARDS');
  return out;
}

const ascii = (name) => String(name).normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^[-.]+/, '').slice(-100) || 'file';
export const submissionPrefix = (designerId, submissionId, version) => `submissions/${designerId}/${submissionId}/v${version}/`;
/** Path unik per file (nomor urut mencegah tabrakan `É.svg` / `È.svg` setelah disanitasi). */
export function planUploads(prefix, { ai, artboards, names }) {
  const out = [];
  if (ai) out.push({ file: ai, path: `${prefix}${ascii(ai.name)}` });
  if (names) out.push({ file: names, path: `${prefix}${ascii(names.name)}` });
  artboards.forEach((file, i) => out.push({ file, path: `${prefix}artboards/${String(i + 1).padStart(4, '0')}-${ascii(file.name)}` }));
  return out;
}
