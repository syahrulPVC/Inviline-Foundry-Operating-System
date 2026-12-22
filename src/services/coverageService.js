/**
 * coverageService — Language & Glyph Coverage Matrix (board Produksi).
 *
 * Tidak menambah entitas: rencana & status tim disimpan di field `glyph_coverage`
 * pada record `fonts` (ikut Export/Import backup JSON, terhapus bersama font).
 * Data otomatis dibaca dari ringkasan X-Ray terakhir tiap style
 * (`font_releases_and_xray.xray_report`) — hanya dibaca, tidak diubah.
 *
 * Bentuk field:
 *   glyph_coverage = {
 *     blocks:    { [blockId]: 'AUTO'|'MISSING'|'PARTIAL'|'COMPLETE'|'NA' },
 *     languages: { [langId]:  'AUTO'|'SUPPORTED'|'PARTIAL'|'PLANNED'|'NOT_PLANNED' },
 *     priority:  [{ id, chars, level: 'HIGH'|'MEDIUM'|'LOW', note, done, created_at, done_at }],
 *     note: string,
 *     updated_at: ISO|null,
 *   }
 */
import storage from './storageService.js';
import standards from '../data/glyphStandards.json' with { type: 'json' };

import {
  COVERAGE_BLOCKS,
  BLOCK_IDS,
  BLOCK_STATUS,
  LANGUAGES,
  LANGUAGE_IDS,
  LANGUAGE_STATUS,
  PRIORITY_LEVELS,
} from './coverageDefs.js';

export * from './coverageDefs.js';
const BLOCK_SCORE = { COMPLETE: 100, PARTIAL: 50, MISSING: 0 };

/** Semua karakter yang dicek X-Ray (grup wajib + informasional). */
const GROUP_CHARS = Object.fromEntries([...standards.required, ...standards.informational].map((g) => [g.id, g.chars]));
const KNOWN_CHARS = new Set([...Object.values(GROUP_CHARS).join('')]);

// ---------------------------------------------------------------------------
// Baca & tulis
// ---------------------------------------------------------------------------
export function readCoverage(font) {
  const c = font?.glyph_coverage ?? {};
  const pick = (obj, ids, allowed) =>
    Object.fromEntries(ids.map((id) => [id, allowed.includes(obj?.[id]) ? obj[id] : 'AUTO']));
  return {
    blocks: pick(c.blocks, BLOCK_IDS, BLOCK_STATUS),
    languages: pick(c.languages, LANGUAGE_IDS, LANGUAGE_STATUS),
    priority: Array.isArray(c.priority) ? c.priority.filter((p) => p && typeof p.chars === 'string') : [],
    note: typeof c.note === 'string' ? c.note : '',
    updated_at: c.updated_at ?? null,
  };
}

function patchCoverage(fontId, fn) {
  const font = storage.get('fonts', fontId);
  if (!font) return null;
  const next = { ...fn(readCoverage(font)), updated_at: new Date().toISOString() };
  return storage.update('fonts', fontId, { glyph_coverage: next });
}

export function setBlockStatus(fontId, blockId, status) {
  if (!BLOCK_IDS.includes(blockId) || !BLOCK_STATUS.includes(status)) return null;
  return patchCoverage(fontId, (c) => ({ ...c, blocks: { ...c.blocks, [blockId]: status } }));
}

export function setLanguageStatus(fontId, langId, status) {
  if (!LANGUAGE_IDS.includes(langId) || !LANGUAGE_STATUS.includes(status)) return null;
  return patchCoverage(fontId, (c) => ({ ...c, languages: { ...c.languages, [langId]: status } }));
}

export function setCoverageNote(fontId, note) {
  return patchCoverage(fontId, (c) => ({ ...c, note: String(note ?? '').slice(0, 2000) }));
}

/** Karakter unik tanpa spasi, maks. 200 karakter. */
export function normalizeChars(s) {
  return [...new Set([...String(s ?? '')].filter((ch) => ch.trim()))].join('').slice(0, 200);
}

export function addPriorityGlyphs(fontId, { chars, level = 'MEDIUM', note = '' }) {
  const clean = normalizeChars(chars);
  if (!clean) return null;
  return patchCoverage(fontId, (c) => ({
    ...c,
    priority: [
      ...c.priority,
      {
        id: `pg_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        chars: clean,
        level: PRIORITY_LEVELS.includes(level) ? level : 'MEDIUM',
        note: String(note ?? '').trim().slice(0, 300),
        done: false,
        created_at: new Date().toISOString(),
        done_at: null,
      },
    ],
  }));
}

export function togglePriorityGlyph(fontId, id, done) {
  return patchCoverage(fontId, (c) => ({
    ...c,
    priority: c.priority.map((p) => (p.id === id ? { ...p, done, done_at: done ? new Date().toISOString() : null } : p)),
  }));
}

export function removePriorityGlyph(fontId, id) {
  return patchCoverage(fontId, (c) => ({ ...c, priority: c.priority.filter((p) => p.id !== id) }));
}

// ---------------------------------------------------------------------------
// Sinyal otomatis dari X-Ray
// ---------------------------------------------------------------------------
/** Ringkasan X-Ray terbaru per style (atau release terakhir font bila belum ada style). */
export function latestSummaries(font, releases) {
  const own = releases.filter((r) => r.font_id === font.id && r.xray_report?.coverage);
  const styles = font.styles ?? [];
  const byStyle = styles.map((s) => own.find((r) => r.id === s.latest_release_id)).filter(Boolean);
  if (byStyle.length) return byStyle.map((r) => ({ style: r.style_name ?? null, summary: r.xray_report }));
  const latest = own.find((r) => r.id === font.latest_release_id) ?? null;
  return latest ? [{ style: latest.style_name ?? null, summary: latest.xray_report }] : [];
}

function groupOf(summary, id) {
  const cov = summary.coverage ?? {};
  return [...(cov.groups ?? []), ...(cov.informational ?? [])].find((g) => g.id === id) ?? null;
}

function featureTags(summary) {
  return new Set((summary.features?.list ?? []).map((f) => f.tag));
}

/** Persentase satu blok untuk satu ringkasan X-Ray; null bila data blok tidak ada. */
function blockPctFor(block, summary) {
  const tags = featureTags(summary);
  if (block.id === 'alternates') {
    const lig = ['liga', 'dlig', 'rlig'].some((x) => tags.has(x));
    const alt = ['calt', 'salt', 'swsh'].some((x) => tags.has(x)) || [...tags].some((x) => /^ss\d\d$/.test(x));
    return (lig ? 50 : 0) + (alt ? 50 : 0);
  }
  const groups = block.groups.map((id) => groupOf(summary, id));
  if (groups.some((g) => !g)) return null;
  const total = groups.reduce((a, g) => a + g.total, 0);
  const ok = groups.reduce((a, g) => a + g.ok, 0);
  let pct = total ? (ok / total) * 100 : 100;
  if (block.id === 'figures') pct = pct * 0.8 + (tags.has('tnum') ? 20 : 0);
  return Math.round(pct);
}

/** Karakter yang hilang/kosong menurut X-Ray (gabungan semua style). */
function missingFromSummaries(entries) {
  const out = new Map(); // char → { group, styles:Set }
  for (const { style, summary } of entries) {
    const cov = summary.coverage ?? {};
    for (const g of [...(cov.groups ?? []), ...(cov.informational ?? [])]) {
      for (const c of [...(g.missing ?? []), ...(g.empty ?? [])]) {
        if (!c?.char) continue;
        const cur = out.get(c.char) ?? { char: c.char, unicode: c.unicode, group: g.id, styles: new Set() };
        if (style) cur.styles.add(style);
        out.set(c.char, cur);
      }
    }
  }
  return out;
}

const REQUIRED_GROUPS = new Set(standards.required.map((g) => g.id));

/** Status otomatis bahasa: hanya karakter yang memang dicek X-Ray yang bisa diverifikasi. */
function autoLanguage(lang, blockPct, missing, hasData) {
  if (!hasData) return { status: 'NO_DATA', missing: [], unverified: [] };
  const chars = [...lang.chars];
  const unverified = chars.filter((ch) => !KNOWN_CHARS.has(ch));
  const miss = chars.filter((ch) => KNOWN_CHARS.has(ch) && missing.has(ch));
  const baseOk = blockPct.basic_latin != null && blockPct.basic_latin >= 100;
  if (!baseOk || miss.length) return { status: 'PARTIAL', missing: miss, unverified };
  if (unverified.length) return { status: 'UNVERIFIED', missing: [], unverified };
  return { status: 'SUPPORTED', missing: [], unverified: [] };
}

function readinessOf(pct, openHigh) {
  if (pct == null) return 'NO_DATA';
  if (pct >= 95 && !openHigh) return 'READY';
  if (pct >= 60) return 'GAPS';
  return 'CRITICAL';
}

/**
 * Analisis lengkap satu font: blok, bahasa, glyph prioritas & kesiapan.
 * Nilai per blok = status manual (bila bukan AUTO) atau persentase terendah antar style.
 */
export function analyzeFont(font, releases) {
  const plan = readCoverage(font);
  const entries = latestSummaries(font, releases);
  const hasData = entries.length > 0;

  const blocks = COVERAGE_BLOCKS.map((b) => {
    const autos = entries.map((e) => blockPctFor(b, e.summary)).filter((v) => v != null);
    const auto = autos.length ? Math.min(...autos) : null;
    const manual = plan.blocks[b.id];
    const pct = manual === 'AUTO' ? auto : manual === 'NA' ? null : BLOCK_SCORE[manual];
    const status = manual === 'NA' ? 'NA' : pct == null ? 'NO_DATA' : pct >= 100 ? 'COMPLETE' : pct > 0 ? 'PARTIAL' : 'MISSING';
    return { id: b.id, manual, auto, pct, status };
  });
  const blockPct = Object.fromEntries(blocks.map((b) => [b.id, b.pct]));

  const missing = missingFromSummaries(entries);
  const languages = LANGUAGES.map((l) => {
    const auto = autoLanguage(l, blockPct, missing, hasData);
    const manual = plan.languages[l.id];
    const status = manual === 'AUTO' ? auto.status : manual;
    return { id: l.id, region: l.region, manual, auto, status };
  });

  // Glyph prioritas: otomatis dari X-Ray (wajib → HIGH, lainnya → MEDIUM;
  // karakter bahasa yang direncanakan/didukung tapi hilang → HIGH) + entri manual tim.
  const targetLangs = languages.filter((l) => ['PLANNED', 'SUPPORTED', 'PARTIAL'].includes(l.status) || l.manual === 'AUTO');
  const langOf = (ch) => targetLangs.filter((l) => LANGUAGES.find((x) => x.id === l.id).chars.includes(ch)).map((l) => l.id);
  const autoPriority = [...missing.values()]
    .map((m) => {
      const langs = langOf(m.char);
      const level = REQUIRED_GROUPS.has(m.group) ? 'HIGH' : langs.some((id) => ['PLANNED', 'SUPPORTED'].includes(plan.languages[id])) ? 'HIGH' : 'MEDIUM';
      return { ...m, styles: [...m.styles], langs, level };
    })
    .sort((a, b) => PRIORITY_LEVELS.indexOf(a.level) - PRIORITY_LEVELS.indexOf(b.level));
  // Bahasa direncanakan dengan karakter yang belum bisa diverifikasi X-Ray → perlu dicek manual.
  const toVerify = [
    ...new Set(
      languages
        .filter((l) => ['PLANNED', 'SUPPORTED'].includes(l.manual))
        .flatMap((l) => [...(LANGUAGES.find((x) => x.id === l.id).chars)].filter((ch) => !KNOWN_CHARS.has(ch))),
    ),
  ].join('');

  const manualOpen = plan.priority.filter((p) => !p.done);
  const openHigh = autoPriority.filter((p) => p.level === 'HIGH').length + manualOpen.filter((p) => p.level === 'HIGH').length;
  const scored = blocks.filter((b) => b.pct != null);
  const pct = scored.length ? Math.round(scored.reduce((a, b) => a + b.pct, 0) / scored.length) : null;
  const gaps = blocks.filter((b) => b.pct != null && b.pct < 100).map((b) => b.id);

  return {
    plan,
    hasData,
    styleCount: entries.length,
    blocks,
    languages,
    supported: languages.filter((l) => l.status === 'SUPPORTED').length,
    autoPriority,
    toVerify,
    openPriority: autoPriority.length + manualOpen.length,
    openHigh,
    pct,
    gaps,
    readiness: readinessOf(pct, openHigh),
  };
}
