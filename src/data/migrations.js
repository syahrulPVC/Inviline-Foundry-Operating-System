import { normalizeCategory, DEFAULT_CATEGORY } from './categories.js';
/**
 * Migrasi data antar versi skema. Dipanggil storageService saat aplikasi
 * dibuka (data lokal lama) dan saat import backup JSON versi lama.
 * Fungsi murni: data → data, idempoten (aman dijalankan ulang).
 */
import { SCHEMA_VERSION } from './schema.js';
import { presetChannels } from './channelPresets.js';

const EMPTY_SCHEDULE = { target_launch_date: null, qc_pass_date: null, update_date: null };

/** Lengkapi field v2 pada satu record font (tanpa menimpa yang sudah ada). */
export function normalizeFont(font, releases = []) {
  const f = { ...font };
  f.mood_tags = Array.isArray(f.mood_tags) ? f.mood_tags : [];
  // Preset dicocokkan tanpa peduli huruf; kategori kustom dipertahankan; kosong → default.
  f.category = normalizeCategory(f.category) ?? DEFAULT_CATEGORY;
  f.schedule = { ...EMPTY_SCHEDULE, ...(f.schedule ?? {}) };
  if (!Array.isArray(f.channels)) f.channels = presetChannels(f.id);
  if (!Array.isArray(f.styles)) {
    f.styles = [];
    // v1: satu file per font, kunci IndexedDB = font.id
    const rel = releases.find((r) => r.id === f.latest_release_id);
    const md = rel?.xray_report?.metadata;
    if (f.has_binary && md) {
      const sub = md.subfamily ?? 'Regular';
      f.styles.push({
        id: `sty_${f.id}_v1`,
        name: sub,
        weight: md.weight_class ?? 400,
        italic: /italic|oblique/i.test(sub),
        width: 'Normal',
        tags: [],
        is_variable: Boolean(md.is_variable),
        source: 'AUTO',
        detected: rel.xray_report.style ?? null,
        binary_key: f.id,
        file_name: rel.file_name ?? null,
        format: rel.format ?? null,
        postscript_name: md.postscript_name ?? null,
        latest_release_id: rel.id,
        xray_status: rel.xray_status ?? null,
      });
    }
  }
  return f;
}

/**
 * @param {Record<string, any[]>} data   isi semua entitas
 * @param {number} fromVersion
 * @returns {Record<string, any[]>}
 */
export function migrateData(data, fromVersion = 1) {
  const out = { ...data };
  if (fromVersion < 2) {
    const releases = out.font_releases_and_xray ?? [];
    out.fonts = (out.fonts ?? []).map((f) => normalizeFont(f, releases));
    out.font_releases_and_xray = releases.map((r) => {
      if ('style_id' in r) return r;
      const font = out.fonts.find((f) => f.id === r.font_id);
      const style = font?.styles.find((s) => s.latest_release_id === r.id) ?? null;
      return { ...r, style_id: style?.id ?? null, style_name: style?.name ?? r.xray_report?.metadata?.subfamily ?? null };
    });
    out.handover_notes = (out.handover_notes ?? []).map((n) => ('system' in n ? n : { ...n, system: null }));
  }
  return out;
}

export { SCHEMA_VERSION };
