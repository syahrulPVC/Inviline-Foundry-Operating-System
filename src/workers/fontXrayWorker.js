/**
 * fontXrayWorker — X-Ray deterministik untuk file font Inviline.
 *
 * Aturan teknis: .claude/skills/font-qc-audit/SKILL.md
 * Data karakter wajib: src/data/glyphStandards.json
 *
 * File ini bisa dipakai dua cara:
 *  1. Sebagai Web Worker (lihat src/services/xrayClient.js) — pesan masuk
 *     { id, buffer, fileName }, pesan keluar { id, ok, report | error }.
 *  2. Sebagai modul biasa: `await runFontXray(buffer, fileName)` — dipakai
 *     sebagai fallback dan nantinya oleh worker server (Node) di fase 2.
 *
 * Input sama → output sama (tidak ada timestamp/acak di dalam `report`,
 * kecuali `analyzed_at` yang diisi pemanggil bila perlu).
 */
import * as opentype from 'opentype.js';
import standards from '../data/glyphStandards.json' with { type: 'json' };
import styleStandards from '../data/styleStandards.json' with { type: 'json' };
import { CURRENCY, fontCaps, fontCharset, fontExtras, nonLatin, sideBearings } from '../services/foundryCheck.js';
import { fontSets } from '../services/sketchDefs.js';

// opentype.js: ESM di browser, CJS di Node — ambil `parse` dari keduanya.
const parseFont = opentype.parse ?? opentype.default?.parse;

export const XRAY_ENGINE_VERSION = 'xray-1.3.1';
const MAX_GLYPHS_RETURNED = 1500;

export class FontParseError extends Error {
  constructor(code, message, params = {}) {
    super(message);
    this.name = 'FontParseError';
    this.code = code;
    this.params = params; // untuk terjemahan pesan di UI (ID/EN)
  }
}

// ---------------------------------------------------------------------------
// 1. Deteksi format dari signature biner
// ---------------------------------------------------------------------------
export function detectFormat(bytes) {
  if (bytes.length < 4) return null;
  const sig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (sig === 'OTTO') return 'OTF';
  if (sig === 'true' || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)) return 'TTF';
  if (sig === 'wOF2') return 'WOFF2';
  if (sig === 'wOFF') return 'WOFF';
  return null;
}

const EXT_FORMAT = { ttf: 'TTF', otf: 'OTF', woff2: 'WOFF2' };

async function toSfnt(buffer, format) {
  if (format !== 'WOFF2') return buffer;
  try {
    const mod = await import('woff2-encoder/decompress');
    const decompress = mod.default ?? mod.decompress;
    const out = await decompress(buffer);
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
  } catch (e) {
    throw new FontParseError(
      'WOFF2_DECOMPRESS_FAILED',
      `WOFF2 tidak bisa didekompresi (${e?.message ?? e}). Coba ekspor ulang WOFF2 atau unggah versi OTF/TTF.`,
      { detail: String(e?.message ?? e) },
    );
  }
}

// ---------------------------------------------------------------------------
// 2. Helper metadata
// ---------------------------------------------------------------------------
function nameValue(font, ...keys) {
  for (const key of keys) {
    const entry = font.names?.[key] ?? font.names?.windows?.[key] ?? font.names?.macintosh?.[key] ?? font.names?.unicode?.[key];
    if (!entry) continue;
    const v = entry.en ?? entry['en-US'] ?? Object.values(entry)[0];
    if (v && String(v).trim()) return String(v).trim();
  }
  return null;
}

const hex = (cp) => cp.toString(16).toUpperCase().padStart(4, '0');
export const uLabel = (cp) => `U+${hex(cp)}`;

const WHITESPACE = new Set([
  0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x0085, 0x00a0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003,
  0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);
const ZERO_WIDTH = new Set(standards.zeroWidthAllowed.map((h) => parseInt(h, 16)));
const mayBeEmpty = (cp) => WHITESPACE.has(cp) || ZERO_WIDTH.has(cp);
const REQUIRED_CPS = new Set(standards.required.flatMap((g) => [...g.chars].map((c) => c.codePointAt(0))));

function glyphHasContours(glyph) {
  try {
    const cmds = glyph.path?.commands ?? glyph.getPath?.(0, 0, 72)?.commands ?? [];
    return cmds.length > 0;
  } catch {
    return false;
  }
}

function glyphBBox(glyph) {
  try {
    const m = glyph.getMetrics();
    if (!Number.isFinite(m.yMax)) return null;
    return m;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 3. Audit karakter
// ---------------------------------------------------------------------------
function checkChar(font, ch) {
  const cp = ch.codePointAt(0);
  const index = font.charToGlyphIndex(ch);
  if (!index) return { char: ch, unicode: uLabel(cp), status: 'MISSING' };
  const glyph = font.glyphs.get(index);
  if (!mayBeEmpty(cp) && !glyphHasContours(glyph)) {
    return { char: ch, unicode: uLabel(cp), status: 'EMPTY', glyph_index: index };
  }
  return { char: ch, unicode: uLabel(cp), status: 'OK', glyph_index: index };
}

function auditGroup(font, group) {
  const chars = [...group.chars].map((ch) => checkChar(font, ch));
  const missing = chars.filter((c) => c.status === 'MISSING');
  const empty = chars.filter((c) => c.status === 'EMPTY');
  const ok = chars.length - missing.length - empty.length;
  return {
    id: group.id,
    label: group.label,
    total: chars.length,
    ok,
    coverage: chars.length ? Math.round((ok / chars.length) * 1000) / 10 : 100,
    status: missing.length || empty.length ? 'FAIL' : 'PASS',
    missing: missing.map(({ char, unicode }) => ({ char, unicode })),
    empty: empty.map(({ char, unicode }) => ({ char, unicode })),
  };
}

/** Nama glyph yang benar-benar berisi gambar. */
function inkedNames(font) {
  const inked = new Set();
  for (let i = 0; i < font.glyphs.length; i++) {
    const g = font.glyphs.get(i);
    if (g.name && glyphHasContours(g)) inked.add(g.name);
  }
  return inked;
}

/** Pemeriksaan ala MyFonts (peringatan, tidak memengaruhi PASS/FAIL). `codepoints` = isi cmap font. */
function auditFoundry(font, style, features, codepoints, inked, notes) {
  const charset = fontCharset((c) => checkChar(font, c).status === 'OK', inked);
  const bearings = sideBearings(
    (c) => {
      const { status, glyph_index: index } = checkChar(font, c);
      const g = status === 'OK' ? font.glyphs.get(index) : null;
      const m = g && glyphBBox(g);
      return m ? { left: m.xMin, right: g.advanceWidth - m.xMax } : null;
    },
    font.unitsPerEm,
    { italic: style.italic },
  );
  const okIndex = (c) => {
    const r = checkChar(font, c);
    return r.status === 'OK' ? r.glyph_index : 0;
  };
  const currency = CURRENCY.filter((c) => !okIndex(c));
  const caps = fontCaps(okIndex);
  const scripts = nonLatin(codepoints);
  // Font non-Latin boleh tidak berisi huruf Latin sama sekali.
  const latin = !scripts || scripts.latin;
  const absent = latin ? [...charset.missing, ...charset.unusual] : [];
  if (caps?.state === 'double') notes.push(note('warn', 'FOUNDRY_DOUBLE_MAPPED', `Huruf kecil memakai glyph kapital yang sama: ${caps.chars.join(' ')}`, { list: caps.chars.join(' ') }));
  if (currency.length && latin) notes.push(note('warn', 'FOUNDRY_CURRENCY', `Simbol mata uang belum ada: ${currency.join(' ')}`, { list: currency.join(' ') }));
  if (absent.length) notes.push(note('warn', 'FOUNDRY_CHARSET', `${absent.length} dari ${charset.total} karakter minimum MyFonts hilang atau dikodekan tidak biasa: ${absent.join(' ')}`, { count: absent.length, total: charset.total, list: absent.join(' ') }));
  if (bearings.off.length) {
    const list = bearings.off.map((b) => `${b.char} (${b.left}/${b.right})`).join(', ');
    notes.push(note('warn', 'SIDE_BEARING', `Bantalan kiri/kanan tidak seimbang: ${list}`, { list }));
  }
  return { charset, currency, caps, scripts, bearings, extras: fontExtras(features.list.map((f) => f.tag)) };
}

// ---------------------------------------------------------------------------
// 4. Metrik vertikal
// ---------------------------------------------------------------------------
function measureHeight(font, ch, pick) {
  const idx = font.charToGlyphIndex(ch);
  if (!idx) return null;
  const m = glyphBBox(font.glyphs.get(idx));
  return m ? Math.round(pick(m)) : null;
}

function extractMetrics(font, notes) {
  const os2 = font.tables.os2 ?? {};
  const hhea = font.tables.hhea ?? {};
  const upm = font.unitsPerEm;

  const capFromOs2 = os2.sCapHeight || null;
  const xFromOs2 = os2.sxHeight || null;
  const capMeasured = measureHeight(font, 'H', (m) => m.yMax);
  const xMeasured = measureHeight(font, 'x', (m) => m.yMax);
  const ascMeasured = measureHeight(font, 'd', (m) => m.yMax) ?? measureHeight(font, 'h', (m) => m.yMax);
  const descMeasured = measureHeight(font, 'p', (m) => m.yMin) ?? measureHeight(font, 'g', (m) => m.yMin);

  const metrics = {
    upm,
    ascender: font.ascender ?? hhea.ascender ?? null,
    descender: font.descender ?? hhea.descender ?? null,
    line_gap: hhea.lineGap ?? 0,
    cap_height: capFromOs2 ?? capMeasured,
    x_height: xFromOs2 ?? xMeasured,
    baseline: 0,
    typo_ascender: os2.sTypoAscender ?? null,
    typo_descender: os2.sTypoDescender ?? null,
    typo_line_gap: os2.sTypoLineGap ?? null,
    win_ascent: os2.usWinAscent ?? null,
    win_descent: os2.usWinDescent ?? null,
    measured: {
      cap_height_H: capMeasured,
      x_height_x: xMeasured,
      ascender_d: ascMeasured,
      descender_p: descMeasured,
    },
    sources: {
      cap_height: capFromOs2 ? 'OS/2.sCapHeight' : capMeasured != null ? 'bbox glyph "H"' : 'tidak tersedia',
      x_height: xFromOs2 ? 'OS/2.sxHeight' : xMeasured != null ? 'bbox glyph "x"' : 'tidak tersedia',
    },
  };

  const pct = (v) => (v == null ? '—' : `${Math.round((v / upm) * 1000) / 10}% UPM`);
  if (!(metrics.ascender > 0)) notes.push(note('error', 'METRIC_ASCENDER', `Ascender tidak valid (${metrics.ascender}). Harus > 0.`, { value: metrics.ascender }));
  if (!(metrics.descender < 0)) notes.push(note('error', 'METRIC_DESCENDER', `Descender tidak valid (${metrics.descender}). Harus < 0 (di bawah baseline).`, { value: metrics.descender }));
  if (metrics.cap_height == null) notes.push(note('warn', 'METRIC_CAP_MISSING', 'Cap height tidak tersedia di OS/2 dan glyph "H" tidak ada.'));
  if (metrics.x_height == null) notes.push(note('warn', 'METRIC_XH_MISSING', 'x-height tidak tersedia di OS/2 dan glyph "x" tidak ada.'));
  if (metrics.cap_height != null && metrics.x_height != null && metrics.x_height > metrics.cap_height) {
    notes.push(note('error', 'METRIC_XH_GT_CAP', `x-height (${metrics.x_height}) lebih tinggi dari cap height (${metrics.cap_height}).`, { x_height: metrics.x_height, cap_height: metrics.cap_height }));
  }
  if (metrics.cap_height != null && metrics.ascender > 0 && metrics.cap_height > metrics.ascender) {
    notes.push(note('warn', 'METRIC_CAP_GT_ASC', `Cap height (${metrics.cap_height}) melebihi ascender (${metrics.ascender}) — huruf kapital bisa terpotong.`, { cap_height: metrics.cap_height, ascender: metrics.ascender }));
  }
  if (capFromOs2 && capMeasured && Math.abs(capFromOs2 - capMeasured) > upm * 0.02) {
    notes.push(note('warn', 'METRIC_CAP_DRIFT', `OS/2.sCapHeight (${capFromOs2}) berbeda > 2% UPM dari tinggi glyph "H" (${capMeasured}).`, { os2: capFromOs2, measured: capMeasured }));
  }
  if (xFromOs2 && xMeasured && Math.abs(xFromOs2 - xMeasured) > upm * 0.02) {
    notes.push(note('warn', 'METRIC_XH_DRIFT', `OS/2.sxHeight (${xFromOs2}) berbeda > 2% UPM dari tinggi glyph "x" (${xMeasured}).`, { os2: xFromOs2, measured: xMeasured }));
  }
  // Windows memakai usWin* sebagai tinggi baris & batas gambar. Satu catatan untuk kedua field:
  // alert QC dideduplikasi per kode.
  const { win_ascent: winAsc, win_descent: winDesc } = metrics;
  const winMax = upm * standards.winMetricMaxRatio;
  if (winAsc > winMax || winDesc > winMax) {
    notes.push(
      note('error', 'METRIC_WIN_HUGE', `usWinAscent/usWinDescent tidak wajar (${winAsc}/${winDesc}, batas ${winMax}) — di Windows teks terdorong keluar area dan tidak terlihat. Isi sesuai tinggi glyph tertinggi dan terendah, lalu export ulang.`, {
        win_ascent: winAsc,
        win_descent: winDesc,
        max: winMax,
      }),
    );
  }
  const winZero = [winAsc === 0 && 'usWinAscent', winDesc === 0 && metrics.measured.descender_p < 0 && 'usWinDescent'].filter(Boolean).join(', ');
  if (winZero) notes.push(note('warn', 'METRIC_WIN_ZERO', `${winZero} bernilai 0 — bagian huruf bisa terpotong di Windows.`, { fields: winZero }));
  if (winAsc > 0 && metrics.measured.ascender_d != null && metrics.win_ascent < metrics.measured.ascender_d) {
    notes.push(note('warn', 'METRIC_WIN_CLIP', `usWinAscent (${metrics.win_ascent}) < tinggi ascender glyph — risiko clipping di Windows.`, { win_ascent: metrics.win_ascent, measured: metrics.measured.ascender_d }));
  }
  metrics.summary = {
    cap_height: pct(metrics.cap_height),
    x_height: pct(metrics.x_height),
    ascender: pct(metrics.ascender),
    descender: pct(metrics.descender),
  };
  return metrics;
}

// ---------------------------------------------------------------------------
// 5. Fitur OpenType
// ---------------------------------------------------------------------------
function collectFeatures(table, source, into) {
  for (const f of table?.features ?? []) {
    const tag = f.tag ?? f.featureTag;
    if (!tag) continue;
    const entry = into.get(tag) ?? { tag, tables: [], lookups: 0 };
    if (!entry.tables.includes(source)) entry.tables.push(source);
    entry.lookups += f.feature?.lookupListIndexes?.length ?? 0;
    into.set(tag, entry);
  }
}

function featureLabel(tag) {
  if (standards.trackedFeatures[tag]) return standards.trackedFeatures[tag];
  const ss = /^ss(\d\d)$/.exec(tag);
  if (ss) return `Stylistic Set ${parseInt(ss[1], 10)}`;
  const cv = /^cv(\d\d)$/.exec(tag);
  if (cv) return `Character Variant ${parseInt(cv[1], 10)}`;
  return 'Fitur lain';
}

function extractFeatures(font) {
  const map = new Map();
  collectFeatures(font.tables.gsub, 'GSUB', map);
  collectFeatures(font.tables.gpos, 'GPOS', map);
  const hasLegacyKern = font.kerningPairs && Object.keys(font.kerningPairs).length > 0;
  if (hasLegacyKern && !map.has('kern')) map.set('kern', { tag: 'kern', tables: ['kern (legacy)'], lookups: 0 });
  const scripts = new Set();
  for (const t of [font.tables.gsub, font.tables.gpos]) for (const s of t?.scripts ?? []) scripts.add(s.tag);
  return {
    list: [...map.values()]
      .map((f) => ({ ...f, label: featureLabel(f.tag) }))
      .sort((a, b) => a.tag.localeCompare(b.tag)),
    scripts: [...scripts].sort(),
    has_kerning: map.has('kern'),
    legacy_kern_pairs: hasLegacyKern ? Object.keys(font.kerningPairs).length : 0,
  };
}

// ---------------------------------------------------------------------------
// 6. Daftar glyph (untuk Glyph Grid di UI; tidak dipersist ke localStorage)
// ---------------------------------------------------------------------------
function extractGlyphs(font, notes) {
  const out = [];
  const emptyUnicode = [];
  const n = font.glyphs.length;
  for (let i = 0; i < n; i++) {
    const g = font.glyphs.get(i);
    const unicodes = g.unicodes?.length ? g.unicodes : g.unicode != null ? [g.unicode] : [];
    const hasContours = glyphHasContours(g);
    if (unicodes.length && !hasContours && !unicodes.some((cp) => mayBeEmpty(cp) || REQUIRED_CPS.has(cp))) emptyUnicode.push(uLabel(unicodes[0]));
    if (out.length < MAX_GLYPHS_RETURNED) {
      let path = '';
      try {
        path = hasContours ? g.path.toPathData({ decimalPlaces: 1, flipY: false }) : '';
      } catch {
        path = '';
      }
      const bb = hasContours ? glyphBBox(g) : null;
      out.push({
        index: i,
        name: g.name ?? null,
        unicodes: unicodes.map(uLabel),
        char: unicodes[0] != null ? String.fromCodePoint(unicodes[0]) : null,
        advance_width: g.advanceWidth ?? null,
        lsb: g.leftSideBearing ?? null,
        bbox: bb ? { xMin: Math.round(bb.xMin), yMin: Math.round(bb.yMin), xMax: Math.round(bb.xMax), yMax: Math.round(bb.yMax) } : null,
        path,
      });
    }
  }
  if (emptyUnicode.length) {
    notes.push(
      note('warn', 'GLYPH_EMPTY_SCAN', `${emptyUnicode.length} glyph ber-unicode tanpa kontur (di luar karakter wajib): ${emptyUnicode.slice(0, 12).join(', ')}${emptyUnicode.length > 12 ? ', …' : ''}`, {
        count: emptyUnicode.length,
        list: `${emptyUnicode.slice(0, 12).join(', ')}${emptyUnicode.length > 12 ? ', …' : ''}`,
      }),
    );
  }
  return { glyphs: out, truncated: n > MAX_GLYPHS_RETURNED, empty_unicode_glyphs: emptyUnicode };
}

const note = (level, code, message, params = {}) => ({ level, code, message, params });

// Nilai kerning untuk preset pasangan rawan (AV, To, WA, …). "\"A\"" dipecah
// menjadi pasangan berurutan: "A dan A".
//
// Resolver sendiri (bukan font.getKerningValue) karena opentype.js tidak bisa
// membaca lookup GPOS Extension (type 9) dan berhenti di subtable pertama.
// Bila kerning ada tetapi tidak terbaca, nilai = null (bukan 0 palsu).
function createKernResolver(font) {
  const gpos = font.tables.gpos;
  const layout = font.position;
  const lookups = [];
  let unreadable = false;
  if (gpos?.features?.length && layout) {
    const idx = new Set();
    for (const f of gpos.features) if (f.tag === 'kern') for (const i of f.feature?.lookupListIndexes ?? []) idx.add(i);
    for (const i of [...idx].sort((a, b) => a - b)) {
      const lk = gpos.lookups?.[i];
      if (!lk) continue;
      if (lk.lookupType === 2) lookups.push(lk.subtables ?? []);
      else unreadable = true;
    }
  }
  const legacy = font.kerningPairs && Object.keys(font.kerningPairs).length ? font.kerningPairs : null;
  const hasGposKern = lookups.length > 0 || unreadable;

  const resolve = (l, r) => {
    if (!hasGposKern) return legacy ? legacy[`${l},${r}`] || 0 : 0;
    let total = 0;
    for (const subtables of lookups) {
      for (const st of subtables) {
        if (layout.getCoverageIndex(st.coverage, l) < 0) continue;
        if (st.posFormat === 1) {
          const set = st.pairSets[layout.getCoverageIndex(st.coverage, l)] ?? [];
          const hit = set.find((p) => p.secondGlyph === r);
          if (hit) {
            total += hit.value1?.xAdvance || 0;
            break;
          }
          continue; // format 1 tanpa pasangan ini → coba subtable berikutnya
        }
        if (st.posFormat === 2) {
          const c1 = layout.getGlyphClass(st.classDef1, l);
          const c2 = layout.getGlyphClass(st.classDef2, r);
          total += st.classRecords?.[c1]?.[c2]?.value1?.xAdvance || 0;
          break;
        }
      }
    }
    if (total === 0 && unreadable) return null;
    return total;
  };
  return { resolve, unreadable };
}

function pairKerning(font) {
  const { resolve, unreadable } = createKernResolver(font);
  const presets = [];
  for (const preset of standards.kerningPairPresets) {
    const chars = [...preset];
    const pairs = [];
    for (let i = 0; i < chars.length - 1; i++) {
      const l = font.charToGlyphIndex(chars[i]);
      const r = font.charToGlyphIndex(chars[i + 1]);
      let value = null;
      if (l && r) {
        try {
          value = resolve(l, r);
        } catch {
          value = null;
        }
      }
      pairs.push({ pair: chars[i] + chars[i + 1], value });
    }
    presets.push({ preset, pairs });
  }
  return { unreadable_lookups: unreadable, presets };
}

// ---------------------------------------------------------------------------
// 6b. Metadata tambahan & deteksi style
// ---------------------------------------------------------------------------
// opentype.js mengembalikan LONGDATETIME sebagai detik Unix (sudah dikurangi
// offset 1904). Nilai ≤ 0 atau di luar 1984–2100 dianggap tidak valid.
function longDateTimeToIso(v) {
  if (!Number.isFinite(v) || v <= 441763200 || v > 4102444800) return null;
  return new Date(v * 1000).toISOString();
}

/** OS/2.fsType → daftar kode izin embedding (diterjemahkan di UI). */
function fsTypeFlags(fsType) {
  if (fsType == null) return [];
  const flags = [];
  const usage = fsType & 0x000f;
  if (usage === 0) flags.push('INSTALLABLE');
  if (usage & 0x0002) flags.push('RESTRICTED');
  if (usage & 0x0004) flags.push('PREVIEW_PRINT');
  if (usage & 0x0008) flags.push('EDITABLE');
  if (fsType & 0x0100) flags.push('NO_SUBSETTING');
  if (fsType & 0x0200) flags.push('BITMAP_ONLY');
  return flags;
}

const normWord = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, '');

function tokenizeStyleName(str) {
  if (!str) return [];
  // "BoldItalic", "SemiBold-Condensed" → ["Bold", "Italic"], ["Semi", "Bold", "Condensed"]
  return str
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[\s\-_.,/]+/)
    .filter(Boolean);
}

/** Cari keyword terpanjang dulu (mis. "extra bold" sebelum "bold"). */
function matchKeywords(compact, table) {
  const all = [];
  for (const entry of table) for (const kw of entry.keywords) all.push({ kw: normWord(kw), entry });
  all.sort((a, b) => b.kw.length - a.kw.length);
  for (const { kw, entry } of all) if (kw && compact.includes(kw)) return { entry, kw };
  return null;
}

const weightName = (w) => {
  const nearest = styleStandards.weights.reduce((a, b) => (Math.abs(b.value - w) < Math.abs(a.value - w) ? b : a));
  return nearest.name;
};

/**
 * Deteksi style dari name table (sub/typographic subfamily, full name),
 * OS/2 (usWeightClass, usWidthClass, fsSelection), head.macStyle,
 * post.italicAngle dan fvar. Hasil deterministik dan dipakai sebagai
 * usulan awal — pengguna boleh override di katalog.
 */
export function detectStyle(font, metadata, notes = []) {
  const os2 = font.tables.os2 ?? {};
  const fsSel = os2.fsSelection ?? 0;
  const macStyle = font.tables.head?.macStyle ?? 0;
  const italicAngle = font.tables.post?.italicAngle ?? 0;
  const fvar = font.tables.fvar ?? null;

  const rawName = metadata.subfamily ?? metadata.legacy_subfamily ?? '';
  // full name tanpa nama family membantu font yang subfamily-nya hanya "Regular"
  const fullTail = metadata.full_name && metadata.family && metadata.full_name.startsWith(metadata.family)
    ? metadata.full_name.slice(metadata.family.length).trim()
    : '';
  const nameSource = [rawName, fullTail].filter(Boolean).join(' ');
  const compact = normWord(nameSource);
  const tokens = tokenizeStyleName(nameSource);

  // --- weight
  const nameWeight = matchKeywords(compact.replace(/semicondensed|semiextended|semiexpanded/g, ''), styleStandards.weights);
  const sources = {};
  let weight = os2.usWeightClass || null;
  sources.weight = weight ? 'OS/2.usWeightClass' : null;
  if (!weight && nameWeight) {
    weight = nameWeight.entry.value;
    sources.weight = 'name';
  }
  // --- width
  const nameWidth = matchKeywords(compact, styleStandards.widths);
  let widthClass = os2.usWidthClass || null;
  sources.width = widthClass ? 'OS/2.usWidthClass' : null;
  if ((!widthClass || widthClass === 5) && nameWidth) {
    widthClass = nameWidth.entry.value;
    sources.width = 'name';
  }
  const widthEntry = styleStandards.widths.find((w) => w.value === widthClass) ?? styleStandards.widths[4];

  // --- slope
  const italicBit = Boolean(fsSel & 0x0001) || Boolean(macStyle & 0x0002);
  const obliqueBit = Boolean(fsSel & 0x0200);
  const tokenSet = new Set(tokens.map(normWord));
  const nameItalic = styleStandards.slopeKeywords.italic.some((k) => tokenSet.has(k) || compact.includes('italic'));
  const nameOblique = styleStandards.slopeKeywords.oblique.some((k) => compact.includes(k));
  const italic = italicBit || obliqueBit || nameItalic || nameOblique || (Number.isFinite(italicAngle) && italicAngle !== 0);
  sources.italic = [
    italicBit && 'OS/2.fsSelection/head.macStyle',
    obliqueBit && 'OS/2.fsSelection (oblique)',
    (nameItalic || nameOblique) && 'name',
    italicAngle && `post.italicAngle ${italicAngle}°`,
  ].filter(Boolean);

  // --- dekorasi (Outline, Rounded, …) — dicocokkan per token
  const decorations = styleStandards.decorations.filter((d) => tokenSet.has(normWord(d)));

  // --- token yang tidak dikenali → style custom
  const known = new Set([
    ...styleStandards.weights.flatMap((w) => w.keywords.flatMap((k) => k.split(' ').map(normWord))),
    ...styleStandards.widths.flatMap((w) => w.keywords.flatMap((k) => k.split(' ').map(normWord))),
    ...styleStandards.slopeKeywords.italic,
    ...styleStandards.slopeKeywords.oblique,
    ...styleStandards.decorations.map(normWord),
    'semi', 'extra', 'ultra', 'demi', 'regular', 'variable', 'vf', 'var',
  ]);
  const unknownTokens = tokens.filter((t) => !known.has(normWord(t)) && !/^\d+$/.test(t));

  // --- variable font
  const axes = (fvar?.axes ?? []).map((a) => ({ tag: a.tag, name: a.name?.en ?? null, min: a.minValue, default: a.defaultValue, max: a.maxValue }));
  const instances = (fvar?.instances ?? []).map((i) => ({
    name: (i.name && (i.name.en ?? Object.values(i.name)[0])) || null,
    coordinates: i.coordinates,
  }));
  const isVariable = Boolean(fvar);
  if (isVariable) {
    const wght = axes.find((a) => a.tag === 'wght');
    if (wght && !os2.usWeightClass) {
      weight = Math.round(wght.default);
      sources.weight = 'fvar wght default';
    }
  }
  const hasSlopeAxis = axes.some((a) => a.tag === 'ital' || a.tag === 'slnt');

  // --- nama klasifikasi (komposisi standar)
  const wName = weight ? weightName(weight) : 'Regular';
  const parts = [];
  if (widthEntry.name !== 'Normal') parts.push(widthEntry.name);
  if (wName !== 'Regular') parts.push(wName);
  parts.push(...decorations);
  if (italic) parts.push(obliqueBit || (nameOblique && !nameItalic) ? 'Oblique' : 'Italic');
  let classification = parts.join(' ') || 'Regular';
  if (isVariable) classification = italic && !hasSlopeAxis ? 'Variable Italic' : 'Variable';

  // Nama tampilan: nama dari desainer (subfamily) diutamakan — itu yang terlihat
  // di aplikasi desain & marketplace. Pengecualian: variable font, subfamily
  // kosong, atau label RIBBI "lemah" (Regular/Italic) yang tidak cocok dengan
  // OS/2 (font lama yang menaruh weight di nama family) → pakai klasifikasi.
  const custom = !isVariable && unknownTokens.length > 0;
  const cleaned = rawName.replace(/\bregular\s+(italic|oblique)\b/i, '$1').replace(/\s+/g, ' ').trim();
  const weakLabel = /^(regular|normal|book|roman|italic|oblique|regular italic)$/i.test(rawName.trim());
  let name;
  if (isVariable || !cleaned) name = classification;
  else if (weakLabel && normWord(cleaned) !== normWord(classification)) name = classification;
  else name = cleaned;

  // --- konsistensi (warning, tidak mengubah PASS/FAIL)
  if (nameWeight && os2.usWeightClass && Math.abs(nameWeight.entry.value - os2.usWeightClass) >= styleStandards.mismatchWeightDelta) {
    notes.push(
      note('warn', 'STYLE_WEIGHT_MISMATCH', `Nama style menyiratkan ${nameWeight.entry.name} (${nameWeight.entry.value}) tetapi OS/2.usWeightClass = ${os2.usWeightClass}.`, {
        name_weight: nameWeight.entry.name,
        name_value: nameWeight.entry.value,
        weight_class: os2.usWeightClass,
      }),
    );
  }
  if ((nameItalic || nameOblique) && !(italicBit || obliqueBit)) {
    notes.push(note('warn', 'STYLE_ITALIC_MISMATCH', 'Nama style menyebut Italic/Oblique tetapi bit italic di OS/2.fsSelection/head.macStyle tidak aktif — style bisa salah dikelompokkan di aplikasi desain.'));
  } else if ((italicBit || obliqueBit) && !(nameItalic || nameOblique) && !isVariable) {
    notes.push(note('warn', 'STYLE_ITALIC_MISMATCH_BIT', 'Bit italic di OS/2.fsSelection/head.macStyle aktif tetapi nama style tidak menyebut Italic/Oblique.'));
  }

  const hasMismatch = notes.some((n) => n.code.startsWith('STYLE_') && n.code.includes('MISMATCH'));
  const confidence = hasMismatch
    ? 'low'
    : sources.weight === 'OS/2.usWeightClass' && (!nameWeight || nameWeight.entry.value === weightNameValue(weight))
      ? 'high'
      : nameSource
        ? 'medium'
        : 'low';

  return {
    name,
    classification,
    raw_subfamily: rawName || null,
    weight: weight ?? 400,
    weight_name: wName,
    width_class: widthEntry.value,
    width: widthEntry.name,
    italic,
    oblique: obliqueBit || (nameOblique && !nameItalic),
    decorations,
    custom,
    unknown_tokens: unknownTokens,
    is_variable: isVariable,
    axes,
    named_instances: instances,
    sources,
    confidence,
  };
}

function weightNameValue(w) {
  if (!w) return 400;
  return styleStandards.weights.reduce((a, b) => (Math.abs(b.value - w) < Math.abs(a.value - w) ? b : a)).value;
}

// ---------------------------------------------------------------------------
// 7. Entry point
// ---------------------------------------------------------------------------
/**
 * @param {ArrayBuffer} buffer
 * @param {string} fileName
 * @returns {Promise<{summary: object, glyphs: object[], codepoints: number[]}>}
 *   summary: aman disimpan (JSON kecil). glyphs & codepoints: berat, hanya untuk sesi UI.
 */
export async function runFontXray(buffer, fileName = 'font') {
  if (!(buffer instanceof ArrayBuffer)) {
    if (ArrayBuffer.isView(buffer)) buffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    else throw new FontParseError('INVALID_INPUT', 'Input bukan data biner file.');
  }
  if (buffer.byteLength === 0) throw new FontParseError('EMPTY_FILE', 'File kosong (0 byte).');
  if (buffer.byteLength > standards.maxFileSizeBytes) {
    throw new FontParseError('FILE_TOO_LARGE', `Ukuran file ${(buffer.byteLength / 1048576).toFixed(1)} MB melebihi batas 20 MB.`, { size_mb: (buffer.byteLength / 1048576).toFixed(1) });
  }

  const notes = [];
  const bytes = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  const format = detectFormat(bytes);
  const ext = (fileName.split('.').pop() || '').toLowerCase();

  if (!format || format === 'WOFF') {
    throw new FontParseError(
      format === 'WOFF' ? 'UNSUPPORTED_WOFF1' : 'UNSUPPORTED_FORMAT',
      format === 'WOFF'
        ? 'Format WOFF (v1) belum didukung. Unggah .otf, .ttf, atau .woff2.'
        : 'File rusak atau bukan font (signature tidak dikenali). Coba ekspor ulang dari editor font sebagai .otf/.ttf/.woff2.',
    );
  }
  if (EXT_FORMAT[ext] && EXT_FORMAT[ext] !== format) {
    notes.push(note('warn', 'EXT_MISMATCH', `Ekstensi .${ext} tidak sesuai isi file (${format}). Diproses sebagai ${format}.`, { ext, format }));
  }

  const sfnt = await toSfnt(buffer, format);
  let font;
  try {
    font = parseFont(sfnt);
  } catch (e) {
    throw new FontParseError('PARSE_FAILED', `File rusak atau tidak bisa dibaca (${e?.message ?? e}). Coba ekspor ulang dari editor font.`, { detail: String(e?.message ?? e) });
  }

  const upm = font.unitsPerEm;
  const upmValid = Number.isFinite(upm) && upm >= standards.upmRange.min && upm <= standards.upmRange.max;
  if (!upmValid) notes.push(note('error', 'UPM_INVALID', `UPM ${upm} di luar rentang spesifikasi OpenType (16–16384).`, { upm }));
  else if (![1000, 2048].includes(upm)) notes.push(note('info', 'UPM_UNCOMMON', `UPM ${upm} tidak umum (biasanya 1000 untuk CFF atau 2048 untuk TrueType).`, { upm }));

  const os2 = font.tables.os2 ?? {};
  const head = font.tables.head ?? {};
  const fsType = os2.fsType ?? null;
  const metadata = {
    family: nameValue(font, 'typographicFamily', 'preferredFamily', 'fontFamily'),
    subfamily: nameValue(font, 'typographicSubfamily', 'preferredSubfamily', 'fontSubfamily'),
    legacy_family: nameValue(font, 'fontFamily'),
    legacy_subfamily: nameValue(font, 'fontSubfamily'),
    full_name: nameValue(font, 'fullName'),
    postscript_name: nameValue(font, 'postScriptName'),
    version: nameValue(font, 'version'),
    unique_id: nameValue(font, 'uniqueID'),
    copyright: nameValue(font, 'copyright'),
    trademark: nameValue(font, 'trademark'),
    license: nameValue(font, 'license'),
    license_url: nameValue(font, 'licenseURL'),
    manufacturer: nameValue(font, 'manufacturer'),
    manufacturer_url: nameValue(font, 'manufacturerURL'),
    designer: nameValue(font, 'designer'),
    designer_url: nameValue(font, 'designerURL'),
    description: nameValue(font, 'description'),
    vendor_id: os2.achVendID ? String(os2.achVendID).trim() || null : null,
    created: longDateTimeToIso(head.created),
    modified: longDateTimeToIso(head.modified),
    font_revision: Number.isFinite(head.fontRevision) ? Math.round(head.fontRevision * 1000) / 1000 : null,
    upm,
    glyph_count: font.numGlyphs ?? font.glyphs.length,
    outline_format: font.outlinesFormat === 'cff' ? 'CFF' : font.outlinesFormat === 'truetype' ? 'TrueType' : font.outlinesFormat ?? null,
    weight_class: os2.usWeightClass ?? null,
    width_class: os2.usWidthClass ?? null,
    fs_selection: os2.fsSelection ?? null,
    mac_style: head.macStyle ?? null,
    is_variable: Boolean(font.tables.fvar),
    variable_axes: (font.tables.fvar?.axes ?? []).map((a) => ({ tag: a.tag, min: a.minValue, default: a.defaultValue, max: a.maxValue })),
    fs_type: fsType,
    fs_type_flags: fsTypeFlags(fsType),
    italic_angle: font.tables.post?.italicAngle ?? null,
  };
  if (!metadata.family) notes.push(note('error', 'META_FAMILY_MISSING', 'Nama Font Family (nameID 1/16) kosong.'));
  if (!metadata.version) notes.push(note('warn', 'META_VERSION_MISSING', 'Version string (nameID 5) kosong.'));
  if (!metadata.postscript_name) notes.push(note('warn', 'META_PS_MISSING', 'PostScript name (nameID 6) kosong.'));
  if (fsType != null && (fsType & 0x0002)) {
    notes.push(note('warn', 'FSTYPE_RESTRICTED', 'fsType = Restricted License embedding — font tidak boleh di-embed. Periksa kebijakan lisensi.'));
  }
  if (!metadata.license && !metadata.license_url) {
    notes.push(note('info', 'META_LICENSE_MISSING', 'Deskripsi lisensi (nameID 13) dan URL lisensi (nameID 14) kosong — lengkapi sebelum rilis ke marketplace.'));
  }

  const style = detectStyle(font, metadata, notes);

  const coverage = standards.required.map((g) => auditGroup(font, g));
  const informational = standards.informational.map((g) => auditGroup(font, g));
  for (const g of coverage) {
    if (g.status === 'FAIL') {
      const parts = [];
      if (g.missing.length) parts.push(`MISSING: ${g.missing.map((c) => `${c.char === ' ' ? '␠' : c.char} (${c.unicode})`).join(', ')}`);
      if (g.empty.length) parts.push(`EMPTY: ${g.empty.map((c) => `${c.char} (${c.unicode})`).join(', ')}`);
      notes.push(
        note('error', `CHARSET_${g.id.toUpperCase()}`, `${g.label} tidak lengkap — ${parts.join(' · ')}`, {
          group: g.id,
          missing: g.missing.map((c) => `${c.char === ' ' ? '␠' : c.char} (${c.unicode})`).join(', '),
          empty: g.empty.map((c) => `${c.char} (${c.unicode})`).join(', '),
        }),
      );
    }
  }

  const metrics = extractMetrics(font, notes);
  const features = extractFeatures(font);
  const codepoints = Object.keys(font.tables.cmap?.glyphIndexMap ?? {}).map(Number);
  const inked = inkedNames(font);
  const foundry = auditFoundry(font, style, features, codepoints, inked, notes);
  const tier_sets = fontSets({
    chars: codepoints.map((c) => String.fromCodePoint(c)).filter((c) => checkChar(font, c).status === 'OK'),
    names: inked,
    tags: features.list.map((f) => f.tag),
  });
  if (!features.has_kerning) notes.push(note('warn', 'NO_KERNING', 'Tidak ada kerning (GPOS kern / tabel kern). Periksa pasangan AV, To, WA, LT.'));
  for (const tag of ['liga', 'calt']) {
    if (!features.list.some((f) => f.tag === tag)) notes.push(note('info', `FEATURE_${tag.toUpperCase()}_ABSENT`, `Fitur ${tag} (${standards.trackedFeatures[tag]}) tidak ditemukan.`, { tag }));
  }

  const { glyphs, truncated, empty_unicode_glyphs } = extractGlyphs(font, notes);

  const required_total = coverage.reduce((a, g) => a + g.total, 0);
  const required_ok = coverage.reduce((a, g) => a + g.ok, 0);
  const status = notes.some((n) => n.level === 'error') ? 'FAIL' : 'PASS';

  const summary = {
    engine: XRAY_ENGINE_VERSION,
    status,
    file: { name: fileName, size: buffer.byteLength, format, ext_mismatch: notes.some((n) => n.code === 'EXT_MISMATCH') },
    metadata,
    style,
    metrics,
    coverage: {
      status: coverage.every((g) => g.status === 'PASS') ? 'PASS' : 'FAIL',
      required_total,
      required_ok,
      percent: Math.round((required_ok / required_total) * 1000) / 10,
      groups: coverage,
      informational,
    },
    foundry,
    tier_sets,
    features,
    pair_kerning: pairKerning(font),
    glyph_scan: { returned: glyphs.length, truncated, empty_unicode_count: empty_unicode_glyphs.length, empty_unicode_glyphs: empty_unicode_glyphs.slice(0, 50) },
    notes,
    counts: {
      errors: notes.filter((n) => n.level === 'error').length,
      warnings: notes.filter((n) => n.level === 'warn').length,
      info: notes.filter((n) => n.level === 'info').length,
    },
  };
  return { summary, glyphs, codepoints };
}

// ---------------------------------------------------------------------------
// 8. Web Worker binding
// ---------------------------------------------------------------------------
const isWorkerScope =
  typeof self !== 'undefined' && typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope; // eslint-disable-line no-undef

if (isWorkerScope) {
  self.onmessage = async (event) => {
    const { id, buffer, fileName } = event.data ?? {};
    try {
      const report = await runFontXray(buffer, fileName);
      self.postMessage({ id, ok: true, report });
    } catch (e) {
      self.postMessage({
        id,
        ok: false,
        error: {
          code: e instanceof FontParseError ? e.code : 'UNKNOWN',
          params: e instanceof FontParseError ? e.params : { detail: String(e?.message ?? e) },
          message: e instanceof FontParseError ? e.message : `Kesalahan tak terduga saat X-Ray: ${e?.message ?? e}`,
        },
      });
    }
  };
}
