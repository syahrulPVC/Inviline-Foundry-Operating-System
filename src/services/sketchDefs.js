/**
 * Sketch Detector v1 — logika murni (tanpa browser/Supabase), diuji oleh
 * `scripts/test-sketch-detector.mjs`. Satu artboard = satu glyph.
 *
 * Aturan tier berasal dari `public.font_guidelines_rules`; di sini hanya definisi isi set.
 */
export const TIERS = ['lite', 'standard', 'pro', 'extended'];
export const SUBMISSION_FLAGS = ['BELOW_MIN', 'TIER_UPGRADE_BLOCKED_MISSING_SET'];
export const SUBMISSION_STATUS = ['draft', 'pending_approval', 'needs_revision', 'approved', 'promoted', 'hold_internal'];
export const REVIEW_DECISIONS = ['approve', 'request_revision', 'override_tier', 'hold'];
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
  'NOT_CONFIGURED', 'NO_SESSION', 'POLICY', 'CONFLICT', 'NETWORK', 'UNKNOWN',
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
  sans_serif: 'Sans Serif', market_eu_uk: 'Market EU / UK', market_id_uk: 'Market ID / UK', global_ui: 'Global UI',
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
  return { detected_tier: detected, tier_by_count: byCount, flags, blocked, min_lite: rules[0].min_glyphs, sets: ids.map((s) => checkSet(s, index)), recognized: index.recognized };
}

/**
 * Apakah piksel RGBA berisi gambar? Transparan penuh atau satu warna rata = kosong.
 * Kanvas opak dibandingkan dengan warna sudut kiri-atas (latar artboard).
 */
export function hasInk(data, minPixels = 4) {
  let transparent = false;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 16) { transparent = true; break; }
  let ink = 0;
  for (let i = 0; i < data.length; i += 4) {
    const on = transparent ? data[i + 3] >= 32 : Math.abs(data[i] - data[0]) + Math.abs(data[i + 1] - data[1]) + Math.abs(data[i + 2] - data[2]) > 48;
    if (on && ++ink >= minPixels) return true;
  }
  return false;
}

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
