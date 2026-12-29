/**
 * csvService — Export / Import CSV terstruktur untuk entitas utama:
 * Katalog Font, Style Family, Kanal Marketplace, Listing Marketplace, Rilis & QC log,
 * Lisensi & Royalti (Ledger, khusus admin).
 *
 * Prinsip:
 *  - Hanya memakai API publik storageService (list / replaceAll). Impor dikerjakan pada
 *    SALINAN kerja data (structuredClone), sehingga pratinjau = simulasi persis dari impor
 *    (termasuk baris yang saling bergantung, mis. dua style baru untuk font yang sama).
 *  - Impor tidak pernah menghapus record. Mode: `upsert` (tambah + update), `create`
 *    (hanya tambah baru), `update` (hanya perbarui yang cocok). Kolom yang tidak ada di
 *    file tidak disentuh; sel kosong mengikuti kebijakan `keep` (default) / `clear`.
 *  - Saat diterapkan, rencana dihitung ulang terhadap data terbaru lalu tiap entitas yang
 *    berubah ditulis SEKALI lewat storage.replaceAll → satu event per entitas, sehingga
 *    UI dan Real-Time Database (auto-save ke Supabase Postgres) langsung konsisten.
 *  - Hak akses dicek di sini (lapisan kedua di bawah UI): dataset `admin` (Ledger) hanya
 *    untuk peran dengan aksi `ledger`.
 */
import storage, { newId } from './storageService.js';
import { normalizeCategory, DEFAULT_CATEGORY } from '../data/categories.js';
import { normalizeFont } from '../data/migrations.js';
import { CHANNEL_PRESETS, makeChannel, presetChannels } from '../data/channelPresets.js';
import { makeStyle, sortStyles, TRACKING_CODE_RE, todayIso } from './catalogService.js';
import { readListing, LISTING_TEXT_FIELDS } from './releaseKitService.js';
import { readLedger, sanitizeLicense, sanitizeRoyalty } from './ledgerService.js';
import { canDo } from './accessPolicy.js';
import { assertChannelRelease } from './releaseGate.js';
import { getSession } from './authService.js';
import styleStandards from '../data/styleStandards.json' with { type: 'json' };
import { parseCsv, toCsv, joinMulti, splitMulti, unprotect, CsvParseError } from '../lib/csv.js';
import { CSV_DATASETS, CSV_FILE_LIMIT, CSV_ROW_LIMIT, CSV_MODES, CSV_EMPTY_POLICIES, csvDataset, normalizeHeader } from './csvDefs.js';

export * from './csvDefs.js';

export class CsvError extends Error {
  constructor(code, params = {}) {
    super(code);
    this.code = code;
    this.params = params;
  }
}

const WIDTHS = styleStandards.widths.map((w) => w.name);
const ID_RE = /^[A-Za-z0-9_-]{3,64}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const CLEAR = Symbol('clear');

// ---------------------------------------------------------------------------
// Hak akses
// ---------------------------------------------------------------------------
/** Boleh ekspor/impor dataset ini? Semua peran yang login untuk dataset kerja; Ledger khusus admin. */
export function canCsv(role, datasetId) {
  const ds = csvDataset(datasetId);
  if (!ds || !role || role === 'font_designer') return false;
  return ds.admin ? canDo(role, 'ledger') : true;
}

function guard(datasetId, role = getSession()?.role ?? null) {
  if (!csvDataset(datasetId)) throw new CsvError('UNKNOWN_DATASET', { dataset: datasetId });
  if (!canCsv(role, datasetId)) throw new CsvError('NO_PERMISSION');
}

// ---------------------------------------------------------------------------
// Baris ekspor (juga dipakai untuk diff saat impor)
// ---------------------------------------------------------------------------
const fontRef = (font) => ({ font_id: font?.id ?? '', tracking_code: font?.tracking_code ?? '' });

const ROW_OF = {
  fonts: (f) => ({
    ...fontRef(f),
    name: f.name ?? '',
    family_name: f.family_name ?? '',
    category: f.category ?? '',
    stage_status: f.stage_status ?? '',
    designer: f.designer ?? '',
    current_version: f.current_version ?? '',
    mood_tags: f.mood_tags ?? [],
    description: f.description ?? '',
    target_launch_date: f.schedule?.target_launch_date ?? '',
    qc_pass_date: f.schedule?.qc_pass_date ?? '',
    update_date: f.schedule?.update_date ?? '',
    has_demo: f.has_demo === true,
    asset_url: f.asset_url ?? '',
    thumbnail_url: f.thumbnail_url ?? '',
    style_count: (f.styles ?? []).length,
    updated_at: f.updated_at ?? '',
  }),
  styles: (s, f) => ({
    ...fontRef(f),
    style_id: s.id,
    style_name: s.name ?? '',
    weight: s.weight ?? '',
    italic: Boolean(s.italic),
    width: s.width ?? '',
    tags: s.tags ?? [],
    is_variable: Boolean(s.is_variable),
    postscript_name: s.postscript_name ?? '',
    source: s.source ?? '',
    file_name: s.file_name ?? '',
    format: s.format ?? '',
    xray_status: s.xray_status ?? '',
  }),
  channels: (c, f) => ({
    ...fontRef(f),
    channel_id: c.id,
    preset_key: c.preset_key ?? '',
    channel_name: c.name ?? '',
    group: c.group ?? '',
    status: c.status ?? '',
    scheduled_date: c.scheduled_date ?? '',
    live_date: c.live_date ?? '',
    url: c.url ?? '',
    sku: c.sku ?? '',
    notes: c.notes ?? '',
  }),
  listing: (l, f) => ({
    ...fontRef(f),
    ...Object.fromEntries(LISTING_TEXT_FIELDS.map((k) => [k, l[k] ?? ''])),
    bullets: l.bullets ?? [],
    tags: l.tags ?? [],
  }),
  releases: (r) => ({
    release_id: r.id,
    font_id: r.font_id ?? '',
    tracking_code: r.tracking_code ?? '',
    style_id: r.style_id ?? '',
    style_name: r.style_name ?? '',
    version: r.version ?? '',
    released_at: r.released_at ?? '',
    notes: r.notes ?? '',
    xray_status: r.xray_status ?? '',
    file_name: r.file_name ?? '',
    file_size: r.file_size ?? '',
    format: r.format ?? '',
    source: r.source ?? '',
    created_at: r.created_at ?? '',
  }),
  licenses: (l, f) => ({
    license_id: l.id,
    ...fontRef(f),
    client: l.client ?? '',
    type: l.type ?? '',
    scopes: l.scopes ?? [],
    fee: l.fee ?? 0,
    currency: l.currency ?? '',
    start_date: l.start_date ?? '',
    end_date: l.end_date ?? '',
    invoice_status: l.invoice_status ?? '',
    handover_status: l.handover_status ?? '',
    contract_ref: l.contract_ref ?? '',
    note: l.note ?? '',
  }),
  royalties: (r, f) => ({
    royalty_id: r.id,
    ...fontRef(f),
    period: r.period ?? '',
    channel: r.channel ?? '',
    units: r.units ?? 0,
    amount: r.amount ?? 0,
    currency: r.currency ?? '',
    status: r.status ?? '',
    note: r.note ?? '',
  }),
};

const byCode = (a, b) => String(a.tracking_code ?? '').localeCompare(String(b.tracking_code ?? ''), undefined, { numeric: true });

/** Semua baris dataset (objek per kolom) dari data saat ini. */
export function datasetRows(datasetId, data = snapshot()) {
  const fonts = [...data.fonts].sort(byCode);
  switch (datasetId) {
    case 'fonts':
      return fonts.map((f) => ROW_OF.fonts(f));
    case 'styles':
      return fonts.flatMap((f) => (f.styles ?? []).map((s) => ROW_OF.styles(s, f)));
    case 'channels':
      return fonts.flatMap((f) => (f.channels ?? []).map((c) => ROW_OF.channels(c, f)));
    case 'listing':
      return fonts.map((f) => ROW_OF.listing(readListing(data.kits.find((k) => k.font_id === f.id)), f));
    case 'releases':
      return [...data.releases].sort((a, b) => byCode(a, b) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))).map((r) => ROW_OF.releases(r));
    case 'licenses':
      return fonts.flatMap((f) => readLedger(f).licenses.map((l) => ROW_OF.licenses(l, f)));
    case 'royalties':
      return fonts.flatMap((f) => readLedger(f).royalties.sort((a, b) => a.period.localeCompare(b.period)).map((r) => ROW_OF.royalties(r, f)));
    default:
      return [];
  }
}

const cellOf = (col, value) => (col.type === 'multi' ? joinMulti(value) : value);

function snapshot() {
  return {
    fonts: storage.list('fonts'),
    kits: storage.list('marketing_kits'),
    releases: storage.list('font_releases_and_xray'),
  };
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');

/** { fileName, text, count } — CSV UTF-8 BOM berisi seluruh data dataset. */
export function exportDatasetCsv(datasetId) {
  guard(datasetId);
  const ds = csvDataset(datasetId);
  const rows = datasetRows(datasetId);
  const text = toCsv([ds.columns.map((c) => c.key), ...rows.map((r) => ds.columns.map((c) => cellOf(c, r[c.key])))]);
  return { fileName: `inviline-${datasetId}-${stamp()}.csv`, text, count: rows.length };
}

/** Template kosong (hanya header) untuk diisi. */
export function templateCsv(datasetId) {
  guard(datasetId);
  const ds = csvDataset(datasetId);
  return { fileName: `inviline-${datasetId}-template.csv`, text: toCsv([ds.columns.map((c) => c.key)]) };
}

// ---------------------------------------------------------------------------
// Parsing nilai sel
// ---------------------------------------------------------------------------
const allowedValues = (ds, col) => (ds.id === 'styles' && col.key === 'width' ? WIDTHS : col.values);

function parseNumber(s) {
  let x = s.replace(/[\s ]/g, '');
  if (/^[+-]?\d+,\d+$/.test(x)) x = x.replace(',', '.'); // desimal koma (Excel lokal ID)
  else if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(x)) x = x.replace(/,/g, ''); // pemisah ribuan
  else if (/^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(x)) x = x.replace(/\./g, '').replace(',', '.');
  const n = Number(x);
  return x !== '' && Number.isFinite(n) ? n : NaN;
}

function validDate(s) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const BOOL_TRUE = ['true', '1', 'yes', 'y', 'ya', 'benar'];
const BOOL_FALSE = ['false', '0', 'no', 'n', 'tidak', 'salah'];

/** Sel mentah → { value } | { empty: true } | { error }. */
function parseCell(ds, col, raw) {
  const field = col.key;
  let s = unprotect(String(raw ?? '')).replace(/\r\n?/g, '\n');
  s = col.type === 'text' ? s.trim() : s.trim().replace(/\s*\n\s*/g, ' ');
  if (s === '') return { empty: true };
  const err = (code, params = {}) => ({ error: { code, params: { field, ...params } } });
  switch (col.type) {
    case 'id':
      return ID_RE.test(s) ? { value: s } : err('INVALID_ID', { value: s });
    case 'string':
    case 'text':
      return col.max && s.length > col.max ? err('TOO_LONG', { max: col.max }) : { value: s };
    case 'url':
      if (col.max && s.length > col.max) return err('TOO_LONG', { max: col.max });
      return /^https?:\/\/[^\s]+$/i.test(s) ? { value: s } : err('INVALID_URL', { value: s });
    case 'enum': {
      const list = allowedValues(ds, col);
      const hit = list.find((v) => v.toLowerCase() === s.toLowerCase());
      return hit ? { value: hit } : err('INVALID_ENUM', { value: s, allowed: list.join(' | ') });
    }
    case 'int':
    case 'number': {
      const n = parseNumber(s);
      if (Number.isNaN(n) || (col.type === 'int' && !Number.isInteger(n))) return err('INVALID_NUMBER', { value: s });
      if ((col.min != null && n < col.min) || (col.max != null && n > col.max)) return err('OUT_OF_RANGE', { min: col.min ?? '−∞', max: col.max ?? '∞' });
      return { value: col.type === 'number' ? Math.round(n * 100) / 100 : n };
    }
    case 'bool': {
      const l = s.toLowerCase();
      if (BOOL_TRUE.includes(l)) return { value: true };
      if (BOOL_FALSE.includes(l)) return { value: false };
      return err('INVALID_BOOL', { value: s });
    }
    case 'date': {
      // released_at menyimpan ISO penuh; kolom tanggal lain hanya YYYY-MM-DD.
      if (validDate(s)) return { value: s };
      if (field === 'released_at' && /^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(new Date(s).getTime())) return { value: new Date(s).toISOString() };
      return err('INVALID_DATE', { value: s });
    }
    case 'period':
      return PERIOD_RE.test(s) ? { value: s } : err('INVALID_PERIOD', { value: s });
    case 'multi': {
      const parts = splitMulti(s);
      const list = allowedValues(ds, col);
      const out = [];
      for (const p of parts) {
        if (col.max && p.length > col.max) return err('TOO_LONG', { max: col.max });
        const v = list ? list.find((x) => x.toLowerCase() === p.toLowerCase()) : p;
        if (!v) return err('INVALID_ENUM', { value: p, allowed: list.join(' | ') });
        if (!out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
      }
      if (col.limit && out.length > col.limit) return err('TOO_MANY_VALUES', { max: col.limit });
      return { value: out };
    }
    default:
      return { value: s };
  }
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------
function mapHeader(ds, cells) {
  const lookup = new Map();
  for (const c of ds.columns) {
    lookup.set(c.key, c);
    for (const a of c.aliases ?? []) if (!lookup.has(a)) lookup.set(a, c);
  }
  const columns = []; // per indeks sel: kolom | null
  const unknown = [];
  const readonly = [];
  const seen = new Set();
  cells.forEach((raw, i) => {
    const h = normalizeHeader(raw);
    const col = lookup.get(h) ?? null;
    if (!h) return void (columns[i] = null);
    if (!col) {
      unknown.push(String(raw).trim());
      columns[i] = null;
      return;
    }
    if (seen.has(col.key)) throw new CsvError('HEADER_DUPLICATE', { column: col.key });
    seen.add(col.key);
    if (col.readonly) {
      readonly.push(col.key);
      columns[i] = null;
    } else columns[i] = col;
  });
  for (const group of ds.headerRules) {
    if (!group.some((k) => seen.has(k))) throw new CsvError('HEADER_MISSING', { columns: group.join(' / ') });
  }
  return { columns, unknown, readonly, matched: seen.size, present: [...seen] };
}

/** Dataset lain yang header-nya lebih cocok (petunjuk bila salah memilih tipe data). */
function suggestDataset(currentId, cells, matched) {
  let best = null;
  for (const ds of CSV_DATASETS) {
    if (ds.id === currentId) continue;
    try {
      const m = mapHeader(ds, cells);
      if (m.matched > matched && (!best || m.matched > best.matched)) best = { id: ds.id, matched: m.matched };
    } catch {
      /* header tidak memenuhi dataset ini */
    }
  }
  return best?.id ?? null;
}

// ---------------------------------------------------------------------------
// Salinan kerja & helper
// ---------------------------------------------------------------------------
function workingCopy() {
  const s = snapshot();
  return {
    fonts: structuredClone(s.fonts),
    kits: structuredClone(s.kits),
    releases: structuredClone(s.releases),
    dirty: new Set(),
    now: new Date().toISOString(),
  };
}

function resolveFont(ctx, v) {
  const id = v.font_id;
  const code = v.tracking_code ? v.tracking_code.toUpperCase() : null;
  if (!id && !code) return { error: { code: 'REQUIRED', params: { field: 'font_id / tracking_code' } } };
  const a = id ? ctx.fonts.find((f) => f.id === id) : null;
  const b = code ? ctx.fonts.find((f) => f.tracking_code === code) : null;
  if (a && b && a !== b) return { error: { code: 'FONT_REF_CONFLICT', params: { font_id: id, tracking_code: code } } };
  const font = a ?? b;
  return font ? { font } : { error: { code: 'FONT_NOT_FOUND', params: { ref: code ?? id } } };
}

function nextTrackingCode(ctx) {
  const max = ctx.fonts
    .map((f) => parseInt(String(f.tracking_code).replace(/\D/g, ''), 10))
    .filter(Number.isFinite)
    .reduce((a, b) => Math.max(a, b), 0);
  return `INV-${String(max + 1).padStart(3, '0')}`;
}

const lc = (s) => String(s ?? '').trim().toLowerCase();
const touchFont = (ctx, font) => {
  font.updated_at = ctx.now;
  ctx.dirty.add('fonts');
};

/**
 * Pembuat nilai field: kolom ada & terisi → nilai baru; sel kosong → `keep` (nilai lama)
 * atau `clear` (kosong, hanya untuk field yang boleh kosong); kolom tidak ada → nilai lama.
 * Record baru memakai `def` bila tidak diisi.
 */
function fieldPicker(v, blank, existing, policy) {
  return (key, cur, def, { nullable = true, empty = null } = {}) => {
    if (key in v) return v[key];
    if (!existing) return def;
    if (blank.has(key) && policy === 'clear' && nullable) return empty;
    return cur;
  };
}

// ---------------------------------------------------------------------------
// Handler per dataset: locate → { existing, key, label, build(), commit(next) }
// ---------------------------------------------------------------------------
const HANDLERS = {
  fonts(v, blank, ctx, policy) {
    const code = v.tracking_code?.toUpperCase();
    const existing = (v.font_id && ctx.fonts.find((f) => f.id === v.font_id)) || (code && ctx.fonts.find((f) => f.tracking_code === code)) || null;
    const pick = fieldPicker(v, blank, existing, policy);
    return {
      existing,
      key: existing?.id ?? null,
      label: () => `${code ?? existing?.tracking_code ?? '—'} · ${v.name ?? existing?.name ?? ''}`.trim(),
      before: existing && ROW_OF.fonts(existing),
      build() {
        const errors = [];
        let tracking = existing?.tracking_code;
        if (code) {
          if (!TRACKING_CODE_RE.test(code)) errors.push({ code: 'TRACKING_FORMAT', params: { field: 'tracking_code', value: code } });
          else if (ctx.fonts.some((f) => f.tracking_code === code && f !== existing)) errors.push({ code: 'TRACKING_TAKEN', params: { field: 'tracking_code', value: code } });
          else tracking = code;
        }
        if (!tracking) tracking = nextTrackingCode(ctx);
        const name = pick('name', existing?.name, '', { nullable: false });
        if (!name) errors.push({ code: 'REQUIRED', params: { field: 'name' } });
        const category = 'category' in v ? normalizeCategory(v.category) ?? DEFAULT_CATEGORY : pick('category', existing?.category, DEFAULT_CATEGORY, { nullable: false });
        const id = existing?.id ?? v.font_id ?? newId('font');
        const sched = existing?.schedule ?? {};
        const next = normalizeFont({
          ...(existing ?? { id, latest_release_id: null, has_binary: false, styles: [], channels: presetChannels(id), created_at: ctx.now }),
          tracking_code: tracking,
          name,
          family_name: pick('family_name', existing?.family_name, null),
          category,
          stage_status: pick('stage_status', existing?.stage_status, 'DRAFT', { nullable: false }),
          designer: pick('designer', existing?.designer, '', { empty: '' }),
          current_version: pick('current_version', existing?.current_version, null),
          mood_tags: pick('mood_tags', existing?.mood_tags, [], { empty: [] }),
          description: pick('description', existing?.description, '', { empty: '' }),
          has_demo: pick('has_demo', existing?.has_demo, null),
          asset_url: pick('asset_url', existing?.asset_url, null),
          thumbnail_url: pick('thumbnail_url', existing?.thumbnail_url, null),
          schedule: {
            ...sched,
            target_launch_date: pick('target_launch_date', sched.target_launch_date ?? null, null),
            qc_pass_date: pick('qc_pass_date', sched.qc_pass_date ?? null, null),
            update_date: pick('update_date', sched.update_date ?? null, null),
          },
        });
        return { next, errors, after: ROW_OF.fonts(next) };
      },
      commit(next) {
        next.updated_at = ctx.now;
        if (existing) {
          if (next.tracking_code !== existing.tracking_code) {
            for (const r of ctx.releases) if (r.font_id === existing.id) Object.assign(r, { tracking_code: next.tracking_code, updated_at: ctx.now });
            ctx.dirty.add('releases');
          }
          ctx.fonts[ctx.fonts.indexOf(existing)] = next;
        } else ctx.fonts.push(next);
        ctx.dirty.add('fonts');
        return next.id;
      },
    };
  },

  styles(v, blank, ctx, policy) {
    const ref = resolveFont(ctx, v);
    if (ref.error) return { error: ref.error };
    const font = ref.font;
    let existing = null;
    if (v.style_id) {
      existing = font.styles.find((s) => s.id === v.style_id) ?? null;
      if (!existing && ctx.fonts.some((f) => f !== font && f.styles?.some((s) => s.id === v.style_id))) {
        return { error: { code: 'FONT_MISMATCH', params: { field: 'style_id', value: v.style_id } } };
      }
    }
    if (!existing && v.style_name) existing = font.styles.find((s) => lc(s.name) === lc(v.style_name)) ?? null;
    const pick = fieldPicker(v, blank, existing, policy);
    return {
      existing,
      key: existing ? `${font.id}/${existing.id}` : null,
      label: () => `${font.tracking_code} · ${v.style_name ?? existing?.name ?? ''}`,
      before: existing && ROW_OF.styles(existing, font),
      build() {
        const errors = [];
        const name = pick('style_name', existing?.name, '', { nullable: false });
        if (!name) errors.push({ code: 'REQUIRED', params: { field: 'style_name' } });
        else if (font.styles.some((s) => s !== existing && lc(s.name) === lc(name))) errors.push({ code: 'NAME_TAKEN', params: { field: 'style_name', value: name } });
        const base = existing ?? makeStyle({ ...(v.style_id ? { id: v.style_id } : {}), name: name || 'Regular' });
        const next = {
          ...base,
          name,
          weight: pick('weight', base.weight, base.weight, { nullable: false }),
          italic: pick('italic', base.italic, base.italic, { nullable: false }),
          width: pick('width', base.width, base.width, { nullable: false }),
          tags: pick('tags', base.tags, base.tags, { empty: [] }),
          is_variable: pick('is_variable', base.is_variable, base.is_variable, { nullable: false }),
          postscript_name: pick('postscript_name', base.postscript_name, base.postscript_name ?? null),
        };
        return { next, errors, after: ROW_OF.styles(next, font) };
      },
      commit(next) {
        // Perubahan dari CSV = override manual (hasil deteksi X-Ray tetap di `detected`).
        next.source = 'MANUAL';
        const styles = existing ? font.styles.map((s) => (s === existing ? next : s)) : [...font.styles, next];
        font.styles = sortStyles(styles);
        font.has_binary = styles.some((s) => s.binary_key);
        touchFont(ctx, font);
        return `${font.id}/${next.id}`;
      },
    };
  },

  channels(v, blank, ctx, policy) {
    const ref = resolveFont(ctx, v);
    if (ref.error) return { error: ref.error };
    const font = ref.font;
    const preset = v.preset_key ? CHANNEL_PRESETS.find((p) => p.key === lc(v.preset_key)) : null;
    if (v.preset_key && !preset) return { error: { code: 'INVALID_ENUM', params: { field: 'preset_key', value: v.preset_key, allowed: CHANNEL_PRESETS.map((p) => p.key).join(' | ') } } };
    let existing = null;
    if (v.channel_id) {
      existing = font.channels.find((c) => c.id === v.channel_id) ?? null;
      if (!existing && ctx.fonts.some((f) => f !== font && f.channels?.some((c) => c.id === v.channel_id))) {
        return { error: { code: 'FONT_MISMATCH', params: { field: 'channel_id', value: v.channel_id } } };
      }
    }
    if (!existing && preset) existing = font.channels.find((c) => c.preset_key === preset.key) ?? null;
    if (!existing && v.channel_name) existing = font.channels.find((c) => lc(c.name) === lc(v.channel_name)) ?? null;
    const pick = fieldPicker(v, blank, existing, policy);
    return {
      existing,
      key: existing ? `${font.id}/${existing.id}` : null,
      label: () => `${font.tracking_code} · ${v.channel_name ?? existing?.name ?? preset?.name ?? ''}`,
      before: existing && ROW_OF.channels(existing, font),
      build() {
        const errors = [];
        const name = pick('channel_name', existing?.name, preset?.name ?? '', { nullable: false });
        if (!name) errors.push({ code: 'REQUIRED', params: { field: 'channel_name' } });
        else if (font.channels.some((c) => c !== existing && lc(c.name) === lc(name))) errors.push({ code: 'NAME_TAKEN', params: { field: 'channel_name', value: name } });
        const base = existing ?? makeChannel({ ...(v.channel_id ? { id: v.channel_id } : {}), preset_key: preset?.key ?? null, group: preset?.group ?? 'MARKETPLACE' });
        const next = {
          ...base,
          name,
          group: pick('group', base.group, base.group, { nullable: false }),
          status: pick('status', base.status, base.status, { nullable: false }),
          scheduled_date: pick('scheduled_date', base.scheduled_date, null),
          live_date: pick('live_date', base.live_date, null),
          url: pick('url', base.url, '', { empty: '' }),
          sku: pick('sku', base.sku, '', { empty: '' }),
          notes: pick('notes', base.notes, '', { empty: '' }),
        };
        // Aturan yang sama dengan catalogService.updateChannel.
        if (next.status === 'LIVE' && !next.live_date) next.live_date = todayIso();
        try {
          assertChannelRelease(font, existing, next, { fonts: ctx.fonts, releases: ctx.releases, kits: ctx.kits });
        } catch (e) {
          errors.push({ code: e.code, params: { ...e.params, field: 'status' } });
        }
        return { next, errors, after: ROW_OF.channels(next, font) };
      },
      commit(next) {
        font.channels = existing ? font.channels.map((c) => (c === existing ? next : c)) : [...font.channels, next];
        touchFont(ctx, font);
        return `${font.id}/${next.id}`;
      },
    };
  },

  listing(v, blank, ctx, policy) {
    const ref = resolveFont(ctx, v);
    if (ref.error) return { error: ref.error };
    const font = ref.font;
    const kit = ctx.kits.find((k) => k.font_id === font.id) ?? null;
    const existing = kit?.listing ? kit : null;
    const current = readListing(kit);
    const pick = fieldPicker(v, blank, existing, policy);
    return {
      existing,
      key: font.id,
      label: () => `${font.tracking_code} · ${font.name}`,
      before: existing && ROW_OF.listing(current, font),
      build() {
        const listing = {
          ...current,
          ...Object.fromEntries(LISTING_TEXT_FIELDS.map((k) => [k, pick(k, current[k], '', { empty: '' })])),
          bullets: pick('bullets', current.bullets, [], { empty: [] }),
          tags: pick('tags', current.tags, [], { empty: [] }),
        };
        // Font tanpa listing + baris tanpa isi (mis. ekspor ulang) → tidak membuat kit kosong.
        const noop = !existing && ![...LISTING_TEXT_FIELDS.map((k) => listing[k]), ...listing.bullets, ...listing.tags].some((x) => String(x ?? '').trim());
        return { next: listing, errors: [], after: ROW_OF.listing(listing, font), noop };
      },
      commit(listing) {
        const next = { ...listing, updated_at: ctx.now };
        if (kit) Object.assign(kit, { listing: next, updated_at: ctx.now });
        else ctx.kits.push({ id: newId('mark'), created_at: ctx.now, updated_at: ctx.now, font_id: font.id, release_id: null, tech_facts: null, copy_drafts: [], status: 'DRAFT', listing: next });
        ctx.dirty.add('kits');
        return font.id;
      },
    };
  },

  releases(v, blank, ctx, policy) {
    const existing = v.release_id ? ctx.releases.find((r) => r.id === v.release_id) ?? null : null;
    let font = null;
    if (v.font_id || v.tracking_code) {
      const ref = resolveFont(ctx, v);
      if (ref.error) return { error: ref.error };
      font = ref.font;
      if (existing && existing.font_id !== font.id) return { error: { code: 'FONT_MISMATCH', params: { field: 'release_id', value: existing.id } } };
    } else if (!existing) {
      return { error: { code: 'REQUIRED', params: { field: 'font_id / tracking_code' } } };
    }
    const pick = fieldPicker(v, blank, existing, policy);
    return {
      existing,
      key: existing?.id ?? null,
      label: () => `${existing?.tracking_code ?? font?.tracking_code ?? '—'} · v${v.version ?? existing?.version ?? '?'}`,
      before: existing && ROW_OF.releases(existing),
      build() {
        const errors = [];
        const version = pick('version', existing?.version, '', { nullable: false });
        if (!version) errors.push({ code: 'REQUIRED', params: { field: 'version' } });
        let next;
        if (existing) {
          next = { ...existing, version, released_at: pick('released_at', existing.released_at, null), notes: pick('notes', existing.notes, '', { empty: '' }) };
        } else {
          // Kolom style hanya dipakai saat membuat entri baru (relasi ke anggota family).
          let style = null;
          if (v.style_id) style = font.styles.find((s) => s.id === v.style_id) ?? null;
          else if (v.style_name) style = font.styles.find((s) => lc(s.name) === lc(v.style_name)) ?? null;
          if ((v.style_id || v.style_name) && !style) errors.push({ code: 'STYLE_NOT_FOUND', params: { field: v.style_id ? 'style_id' : 'style_name', value: v.style_id ?? v.style_name } });
          next = {
            id: v.release_id ?? newId('rel'),
            created_at: ctx.now,
            font_id: font.id,
            tracking_code: font.tracking_code,
            style_id: style?.id ?? null,
            style_name: style?.name ?? null,
            version,
            file_name: null,
            file_size: null,
            format: null,
            xray_status: 'PENDING',
            xray_report: null,
            released_at: v.released_at ?? null,
            source: 'CSV',
            notes: v.notes ?? '',
          };
        }
        return { next, errors, after: ROW_OF.releases(next) };
      },
      commit(next) {
        next.updated_at = ctx.now;
        if (existing) ctx.releases[ctx.releases.indexOf(existing)] = next;
        else ctx.releases.push(next);
        ctx.dirty.add('releases');
        return next.id;
      },
    };
  },

  licenses: (v, blank, ctx, policy) => ledgerHandler('licenses', v, blank, ctx, policy),
  royalties: (v, blank, ctx, policy) => ledgerHandler('royalties', v, blank, ctx, policy),
};

function ledgerHandler(kind, v, blank, ctx, policy) {
  const ref = resolveFont(ctx, v);
  if (ref.error) return { error: ref.error };
  const font = ref.font;
  const idKey = kind === 'licenses' ? 'license_id' : 'royalty_id';
  let existing = null;
  let owner = null;
  if (v[idKey]) {
    for (const f of ctx.fonts) {
      const hit = readLedger(f)[kind].find((e) => e.id === v[idKey]);
      if (hit) {
        existing = hit;
        owner = f;
        break;
      }
    }
  }
  if (!existing) {
    const own = readLedger(font)[kind];
    // Kunci alami: lisensi → contract_ref; royalti → periode + kanal.
    existing =
      kind === 'licenses'
        ? (v.contract_ref && own.find((l) => lc(l.contract_ref) === lc(v.contract_ref))) || null
        : (v.period && v.channel && own.find((r) => r.period === v.period && lc(r.channel) === lc(v.channel))) || null;
    if (existing) owner = font;
  }
  const pick = fieldPicker(v, blank, existing, policy);
  const rowOf = ROW_OF[kind];
  return {
    existing,
    key: existing ? `${kind}/${existing.id}` : null,
    label: () => (kind === 'licenses' ? `${font.tracking_code} · ${v.client ?? existing?.client ?? ''}` : `${font.tracking_code} · ${v.period ?? existing?.period ?? ''} ${v.channel ?? existing?.channel ?? ''}`),
    before: existing && rowOf(existing, owner),
    build() {
      const errors = [];
      let merged;
      if (kind === 'licenses') {
        merged = {
          id: existing?.id ?? v.license_id,
          created_at: existing?.created_at,
          client: pick('client', existing?.client, '', { nullable: false }),
          type: pick('type', existing?.type, 'CUSTOM', { nullable: false }),
          scopes: pick('scopes', existing?.scopes, [], { empty: [] }),
          fee: pick('fee', existing?.fee, 0, { empty: 0 }),
          currency: pick('currency', existing?.currency, 'USD', { nullable: false }),
          start_date: pick('start_date', existing?.start_date, null),
          end_date: pick('end_date', existing?.end_date, null),
          invoice_status: pick('invoice_status', existing?.invoice_status, 'NOT_INVOICED', { nullable: false }),
          handover_status: pick('handover_status', existing?.handover_status, 'PENDING', { nullable: false }),
          contract_ref: pick('contract_ref', existing?.contract_ref, '', { empty: '' }),
          note: pick('note', existing?.note, '', { empty: '' }),
        };
        if (!merged.client) errors.push({ code: 'REQUIRED', params: { field: 'client' } });
        if (merged.start_date && merged.end_date && merged.end_date < merged.start_date) errors.push({ code: 'DATE_ORDER', params: { field: 'end_date' } });
      } else {
        merged = {
          id: existing?.id ?? v.royalty_id,
          created_at: existing?.created_at,
          period: pick('period', existing?.period, '', { nullable: false }),
          channel: pick('channel', existing?.channel, '', { nullable: false }),
          units: pick('units', existing?.units, 0, { empty: 0 }),
          amount: pick('amount', existing?.amount, 0, { empty: 0 }),
          currency: pick('currency', existing?.currency, 'USD', { nullable: false }),
          status: pick('status', existing?.status, 'PENDING', { nullable: false }),
          note: pick('note', existing?.note, '', { empty: '' }),
        };
        if (!merged.period) errors.push({ code: 'REQUIRED', params: { field: 'period' } });
        if (!merged.channel) errors.push({ code: 'REQUIRED', params: { field: 'channel' } });
        const clash = readLedger(font).royalties.find((r) => r !== existing && r.period === merged.period && lc(r.channel) === lc(merged.channel));
        if (merged.period && merged.channel && clash) errors.push({ code: 'NAME_TAKEN', params: { field: 'period + channel', value: `${merged.period} ${merged.channel}` } });
      }
      if (errors.length) return { next: null, errors };
      const entry = kind === 'licenses' ? sanitizeLicense(merged) : sanitizeRoyalty(merged);
      return { next: entry, errors: [], after: rowOf(entry, font) };
    },
    commit(entry) {
      entry.updated_at = ctx.now;
      if (owner && owner !== font) {
        const l = readLedger(owner);
        owner.ledger = { ...l, [kind]: l[kind].filter((e) => e.id !== entry.id) };
        touchFont(ctx, owner);
      }
      const l = readLedger(font);
      const list = l[kind].some((e) => e.id === entry.id) ? l[kind].map((e) => (e.id === entry.id ? entry : e)) : [...l[kind], entry];
      font.ledger = { ...l, [kind]: list };
      touchFont(ctx, font);
      return `${kind}/${entry.id}`;
    },
  };
}

// ---------------------------------------------------------------------------
// Rencana impor (pratinjau) & penerapan
// ---------------------------------------------------------------------------
function diffFields(ds, before, after, present) {
  const filled = (x) => x != null && x !== '' && !(Array.isArray(x) && !x.length);
  if (!before) return ds.columns.filter((c) => !c.readonly && present.includes(c.key) && filled(after[c.key])).map((c) => c.key);
  return ds.columns.filter((c) => !c.readonly && JSON.stringify(before[c.key] ?? '') !== JSON.stringify(after[c.key] ?? '')).map((c) => c.key);
}

function readText(input) {
  const text = String(input ?? '');
  if (!text.replace(/^﻿/, '').trim()) throw new CsvError('EMPTY_FILE');
  // Berkas biner (mis. .xlsx yang di-rename) → bukan CSV teks.
  if (/\u0000/.test(text.slice(0, 4096)) || /^PK\u0003\u0004/.test(text)) throw new CsvError('NOT_CSV');
  return text;
}

/**
 * Simulasikan impor tanpa menulis apa pun.
 * @returns {{ dataset, mode, empty, delimiter, headers, unknown, readonly, suggested,
 *             rows: Array<{line, action, label, changes, errors, reason}>, counts, ctx }}
 */
export function planCsvImport(text, { dataset: datasetId, mode = 'upsert', empty = 'keep', role = getSession()?.role ?? null } = {}) {
  guard(datasetId, role);
  if (!CSV_MODES.includes(mode)) mode = 'upsert';
  if (!CSV_EMPTY_POLICIES.includes(empty)) empty = 'keep';
  const ds = csvDataset(datasetId);
  let parsed;
  try {
    parsed = parseCsv(readText(text), { maxRows: CSV_ROW_LIMIT + 1 });
  } catch (e) {
    if (e instanceof CsvParseError) throw new CsvError(e.code, e.params);
    throw e;
  }
  if (!parsed.rows.length) throw new CsvError('EMPTY_FILE');
  const [head, ...data] = parsed.rows;
  if (!data.length) throw new CsvError('NO_ROWS');
  const header = mapHeader(ds, head.cells);
  const suggested = suggestDataset(ds.id, head.cells, header.matched);

  const ctx = workingCopy();
  const seen = new Map(); // kunci record → baris pertama yang menyentuhnya
  const rows = [];
  for (const { line, cells } of data) {
    const row = { line, action: 'error', label: '', changes: [], errors: [], reason: null };
    rows.push(row);
    const v = {};
    const blank = new Set();
    cells.forEach((raw, i) => {
      const col = header.columns[i];
      if (i >= head.cells.length) {
        if (String(raw).trim()) row.errors.push({ code: 'EXTRA_CELLS', params: { field: `#${i + 1}` } });
        return;
      }
      if (!col) return;
      const r = parseCell(ds, col, raw);
      if (r.error) row.errors.push(r.error);
      else if (r.empty) blank.add(col.key);
      else v[col.key] = r.value;
    });
    // Sel yang tidak ada di baris pendek = kosong.
    header.columns.forEach((col, i) => col && i >= cells.length && blank.add(col.key));
    if (row.errors.length) {
      row.label = v.tracking_code ?? v.font_id ?? '';
      continue;
    }
    const h = HANDLERS[ds.id](v, blank, ctx, empty);
    if (h.error) {
      row.errors.push(h.error);
      row.label = v.tracking_code ?? v.font_id ?? '';
      continue;
    }
    row.label = h.label();
    if (h.key && seen.has(h.key)) {
      row.errors.push({ code: 'DUPLICATE_ROW', params: { line: seen.get(h.key) } });
      continue;
    }
    if (mode === 'create' && h.existing) {
      Object.assign(row, { action: 'skip', reason: 'EXISTS' });
      continue;
    }
    if (mode === 'update' && !h.existing) {
      Object.assign(row, { action: 'skip', reason: 'MISSING' });
      continue;
    }
    const built = h.build();
    if (built.errors.length) {
      row.errors.push(...built.errors);
      continue;
    }
    row.changes = built.noop ? [] : diffFields(ds, h.before, built.after, header.present);
    if ((h.existing || built.noop) && !row.changes.length) {
      row.action = 'unchanged';
      seen.set(h.key, line);
      continue;
    }
    seen.set(h.commit(built.next), line);
    row.action = h.existing ? 'update' : 'create';
  }

  const counts = { total: rows.length, create: 0, update: 0, unchanged: 0, skip: 0, error: 0 };
  for (const r of rows) counts[r.action] += 1;
  counts.valid = counts.total - counts.error;
  return {
    dataset: ds.id,
    mode,
    empty,
    delimiter: parsed.delimiter,
    headers: header.present,
    unknown: header.unknown,
    readonly: header.readonly,
    suggested,
    rows,
    counts,
    ctx,
  };
}

/**
 * Terapkan impor: rencana dihitung ulang terhadap data TERBARU (aman bila data berubah
 * sejak pratinjau), lalu entitas yang berubah ditulis sekali. Baris error dilewati.
 */
export function applyCsvImport(text, opts = {}) {
  const plan = planCsvImport(text, opts);
  const { ctx, counts } = plan;
  if (counts.create + counts.update > 0) {
    if (ctx.dirty.has('fonts')) storage.replaceAll('fonts', ctx.fonts);
    if (ctx.dirty.has('kits')) storage.replaceAll('marketing_kits', ctx.kits);
    if (ctx.dirty.has('releases')) storage.replaceAll('font_releases_and_xray', ctx.releases);
  }
  return { ...plan, ctx: undefined, written: counts.create + counts.update };
}

/** Validasi ukuran/tipe berkas sebelum dibaca. */
export function checkCsvFile(file) {
  if (!file) throw new CsvError('EMPTY_FILE');
  if (file.size > CSV_FILE_LIMIT) throw new CsvError('FILE_TOO_LARGE', { max: `${CSV_FILE_LIMIT / 1024 / 1024} MB` });
  const okType = /\.(csv|txt|tsv)$/i.test(file.name ?? '') || /^text\/|csv/i.test(file.type ?? '');
  if (!okType) throw new CsvError('NOT_CSV');
  if (!file.size) throw new CsvError('EMPTY_FILE');
}

/** Ringkasan kolom untuk panduan di UI. */
export function datasetColumns(datasetId) {
  const ds = csvDataset(datasetId);
  if (!ds) return [];
  const keyCols = new Set(ds.headerRules.flat());
  return ds.columns.map((c) => ({
    key: c.key,
    type: c.type === 'url' ? 'string' : c.type,
    readonly: Boolean(c.readonly),
    required: Boolean(c.requiredOnCreate),
    key_column: keyCols.has(c.key),
    create_only: Boolean(c.createOnly),
    values: allowedValues(ds, c) ?? null,
  }));
}
