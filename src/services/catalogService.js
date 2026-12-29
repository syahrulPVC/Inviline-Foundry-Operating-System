import { normalizeCategory, DEFAULT_CATEGORY } from '../data/categories.js';
/**
 * catalogService — operasi domain katalog di atas storageService:
 * tambah/edit/hapus font, kelola style family, kanal marketplace, dan
 * jadwal Smart Foundry. UI memanggil fungsi di sini, bukan memanipulasi
 * array tersemat secara langsung, agar aturan konsisten di satu tempat.
 */
import storage, { newId, nextTrackingCode } from './storageService.js';
import { fontBinaryStore } from './fontBinaryStore.js';
import { removeFontBinaries } from '../lib/foundryStorage.js';
import { dropRuntime } from './fontRuntime.js';
import { normalizeFont } from '../data/migrations.js';
import { makeChannel, presetChannels } from '../data/channelPresets.js';
import { assertChannelRelease } from './releaseGate.js';
import styleStandards from '../data/styleStandards.json' with { type: 'json' };

export const TRACKING_CODE_RE = /^INV-\d{3,}$/;

export class CatalogError extends Error {
  constructor(code, params = {}) {
    super(code);
    this.code = code;
    this.params = params;
  }
}

// ---------------------------------------------------------------------------
// Font
// ---------------------------------------------------------------------------
export function validateTrackingCode(code, exceptId = null) {
  const c = String(code ?? '').trim().toUpperCase();
  if (!TRACKING_CODE_RE.test(c)) throw new CatalogError('TRACKING_FORMAT', { code: c });
  if (storage.list('fonts').some((f) => f.tracking_code === c && f.id !== exceptId)) throw new CatalogError('TRACKING_TAKEN', { code: c });
  return c;
}

export function createFont(fields = {}) {
  const id = newId('font');
  const tracking_code = validateTrackingCode(fields.tracking_code || nextTrackingCode());
  const name = String(fields.name ?? '').trim();
  if (!name) throw new CatalogError('NAME_REQUIRED');
  return storage.create(
    'fonts',
    normalizeFont({
      id,
      tracking_code,
      name,
      family_name: fields.family_name ?? null,
      category: normalizeCategory(fields.category) ?? DEFAULT_CATEGORY,
      mood_tags: fields.mood_tags ?? [],
      stage_status: fields.stage_status ?? 'DRAFT',
      designer: fields.designer ?? '',
      current_version: fields.current_version ?? null,
      latest_release_id: null,
      has_binary: false,
      description: fields.description ?? '',
      styles: fields.styles ?? [],
      schedule: fields.schedule,
      channels: fields.channels ?? presetChannels(id),
    }),
  );
}

/** Edit field font; tracking_code divalidasi & disebarkan ke release log. */
export function updateFont(id, patch) {
  const font = storage.get('fonts', id);
  if (!font) throw new CatalogError('NOT_FOUND');
  const next = { ...patch };
  if ('name' in next) {
    next.name = String(next.name ?? '').trim();
    if (!next.name) throw new CatalogError('NAME_REQUIRED');
  }
  if ('category' in next) {
    next.category = normalizeCategory(next.category);
    if (!next.category) throw new CatalogError('CATEGORY_REQUIRED');
  }
  if ('tracking_code' in next && next.tracking_code !== font.tracking_code) {
    next.tracking_code = validateTrackingCode(next.tracking_code, id);
    for (const r of storage.list('font_releases_and_xray', (r) => r.font_id === id)) {
      storage.update('font_releases_and_xray', r.id, { tracking_code: next.tracking_code });
    }
  }
  return storage.update('fonts', id, next);
}

/** Ringkasan data terkait sebelum hapus (ditampilkan di dialog konfirmasi). */
export function deletionImpact(id) {
  const font = storage.get('fonts', id);
  return {
    font,
    releases: storage.list('font_releases_and_xray', (r) => r.font_id === id).length,
    kits: storage.list('marketing_kits', (k) => k.font_id === id).length,
    notes: storage.list('handover_notes', (n) => n.font_id === id).length,
    files: (font?.styles ?? []).filter((s) => s.binary_key).length,
  };
}

/**
 * Hapus font beserta release log, marketing kit, dan file lokalnya.
 * Catatan (handover_notes) tidak dihapus — dilepas menjadi catatan umum
 * agar riwayat kolaborasi tidak hilang. Job log dibiarkan apa adanya.
 */
export async function deleteFont(id) {
  const font = storage.get('fonts', id);
  if (!font) return;
  for (const r of storage.list('font_releases_and_xray', (r) => r.font_id === id)) storage.remove('font_releases_and_xray', r.id);
  for (const k of storage.list('marketing_kits', (k) => k.font_id === id)) storage.remove('marketing_kits', k.id);
  for (const n of storage.list('handover_notes', (n) => n.font_id === id)) {
    storage.update('handover_notes', n.id, { font_id: null, body: `[${font.tracking_code} ${font.name}] ${n.body}` });
  }
  for (const s of font.styles ?? []) {
    if (s.binary_key) {
      await fontBinaryStore.remove(s.binary_key);
      dropRuntime(s.binary_key);
    }
  }
  storage.remove('fonts', id);
  // File cloud ikut dihapus hanya untuk admin; untuk tim tetap diarsipkan di bucket.
  removeFontBinaries(id);
}

// ---------------------------------------------------------------------------
// Style family
// ---------------------------------------------------------------------------
export function weightToName(w) {
  return styleStandards.weights.reduce((a, b) => (Math.abs(b.value - w) < Math.abs(a.value - w) ? b : a)).name;
}

/** Tebakan atribut dari nama style yang diketik manual (mis. "Bold Italic"). */
export function inferStyleFromName(name) {
  const n = String(name ?? '').toLowerCase();
  const compact = n.replace(/[^a-z]/g, '');
  const pick = (table) => {
    const all = table.flatMap((e) => e.keywords.map((k) => ({ k: k.replace(/[^a-z]/g, ''), e })));
    all.sort((a, b) => b.k.length - a.k.length);
    return all.find(({ k }) => k && compact.includes(k))?.e ?? null;
  };
  const w = pick(styleStandards.weights);
  const wd = pick(styleStandards.widths);
  return {
    weight: w?.value ?? 400,
    italic: /italic|oblique/.test(n),
    width: wd?.name ?? 'Normal',
    is_variable: /variable/.test(n),
    tags: styleStandards.decorations.filter((d) => new RegExp(`\\b${d.toLowerCase()}\\b`).test(n)),
  };
}

export function makeStyle(fields = {}) {
  const base = inferStyleFromName(fields.name ?? 'Regular');
  return {
    id: fields.id ?? newId('sty'),
    name: fields.name ?? 'Regular',
    weight: base.weight,
    italic: base.italic,
    width: base.width,
    tags: base.tags,
    is_variable: base.is_variable,
    source: 'MANUAL',
    detected: null,
    binary_key: null,
    file_name: null,
    format: null,
    postscript_name: null,
    latest_release_id: null,
    xray_status: null,
    ...fields,
  };
}

/** Urutan tampilan ala marketplace: width → weight → upright sebelum italic. */
export function sortStyles(styles) {
  const widthOrder = Object.fromEntries(styleStandards.widths.map((w) => [w.name, w.value]));
  return [...styles].sort(
    (a, b) =>
      Number(a.is_variable) - Number(b.is_variable) ||
      (widthOrder[a.width] ?? 5) - (widthOrder[b.width] ?? 5) ||
      (a.weight ?? 400) - (b.weight ?? 400) ||
      Number(a.italic) - Number(b.italic) ||
      a.name.localeCompare(b.name),
  );
}

function writeStyles(fontId, styles) {
  return storage.update('fonts', fontId, { styles: sortStyles(styles), has_binary: styles.some((s) => s.binary_key) });
}

export function addStyle(fontId, fields) {
  const font = storage.get('fonts', fontId);
  const name = String(fields?.name ?? '').trim();
  if (!name) throw new CatalogError('STYLE_NAME_REQUIRED');
  if (font.styles.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new CatalogError('STYLE_EXISTS', { name });
  return writeStyles(fontId, [...font.styles, makeStyle({ ...fields, name })]);
}

/** Override manual — menandai style sebagai MANUAL (hasil deteksi tetap tersimpan di `detected`). */
export function updateStyle(fontId, styleId, patch, { manual = true } = {}) {
  const font = storage.get('fonts', fontId);
  if ('name' in patch) {
    const name = String(patch.name ?? '').trim();
    if (!name) throw new CatalogError('STYLE_NAME_REQUIRED');
    if (font.styles.some((s) => s.id !== styleId && s.name.toLowerCase() === name.toLowerCase())) throw new CatalogError('STYLE_EXISTS', { name });
    patch = { ...patch, name };
  }
  const styles = font.styles.map((s) => (s.id === styleId ? { ...s, ...patch, source: manual ? 'MANUAL' : s.source } : s));
  return writeStyles(fontId, styles);
}

/** Kembalikan style ke hasil deteksi otomatis terakhir. */
export function resetStyleToDetected(fontId, styleId) {
  const font = storage.get('fonts', fontId);
  const styles = font.styles.map((s) => (s.id === styleId && s.detected ? { ...s, ...styleFieldsFromDetection(s.detected), source: 'AUTO' } : s));
  return writeStyles(fontId, styles);
}

export async function removeStyle(fontId, styleId) {
  const font = storage.get('fonts', fontId);
  const style = font.styles.find((s) => s.id === styleId);
  if (style?.binary_key) {
    await fontBinaryStore.remove(style.binary_key);
    dropRuntime(style.binary_key);
    removeFontBinaries(fontId, styleId);
  }
  return writeStyles(
    fontId,
    font.styles.filter((s) => s.id !== styleId),
  );
}

export function styleFieldsFromDetection(d) {
  return {
    name: d.name,
    weight: d.weight,
    italic: d.italic,
    width: d.width,
    tags: d.decorations ?? [],
    is_variable: d.is_variable,
  };
}

// ---------------------------------------------------------------------------
// Kanal marketplace & showcase
// ---------------------------------------------------------------------------
export function addChannel(fontId, fields) {
  const font = storage.get('fonts', fontId);
  const name = String(fields?.name ?? '').trim();
  if (!name) throw new CatalogError('CHANNEL_NAME_REQUIRED');
  const channel = makeChannel({ ...fields, name });
  assertChannelRelease(font, null, channel);
  return storage.update('fonts', fontId, { channels: [...font.channels, channel] });
}

export function updateChannel(fontId, channelId, patch) {
  const font = storage.get('fonts', fontId);
  const next = { ...patch };
  // Status LIVE tanpa tanggal tayang → isi hari ini; tanggal tayang terisi → status LIVE.
  if (next.status === 'LIVE' && !('live_date' in next)) {
    const ch = font.channels.find((c) => c.id === channelId);
    if (!ch?.live_date) next.live_date = todayIso();
  }
  if (next.scheduled_date && !('status' in next)) {
    const ch = font.channels.find((c) => c.id === channelId);
    if (ch?.status === 'NOT_STARTED' || ch?.status === 'IN_PROGRESS') next.status = 'SCHEDULED';
  }
  const current = font.channels.find((c) => c.id === channelId);
  if (current) assertChannelRelease(font, current, { ...current, ...next });
  return storage.update('fonts', fontId, { channels: font.channels.map((c) => (c.id === channelId ? { ...c, ...next } : c)) });
}

export function removeChannel(fontId, channelId) {
  const font = storage.get('fonts', fontId);
  return storage.update('fonts', fontId, { channels: font.channels.filter((c) => c.id !== channelId) });
}

/** Tambahkan kembali preset yang belum ada (mis. setelah terhapus). */
export function restorePresetChannels(fontId) {
  const font = storage.get('fonts', fontId);
  const have = new Set(font.channels.map((c) => c.preset_key).filter(Boolean));
  const missing = presetChannels().filter((c) => !have.has(c.preset_key));
  return storage.update('fonts', fontId, { channels: [...font.channels, ...missing] });
}

// ---------------------------------------------------------------------------
// Jadwal Smart Foundry
// ---------------------------------------------------------------------------
export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function updateSchedule(fontId, patch) {
  const font = storage.get('fonts', fontId);
  return storage.update('fonts', fontId, { schedule: { ...font.schedule, ...patch } });
}
