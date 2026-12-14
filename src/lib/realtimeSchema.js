/**
 * Pemetaan entitas aplikasi ⇄ baris tabel Postgres (fungsi murni, bisa diuji di Node).
 *
 * UI tetap bekerja dengan record JSON lama (storageService): satu record `fonts` berisi
 * `styles[]`, `channels[]`, `schedule` dan `ledger`. Di database record itu dipecah menjadi
 * tabel terstruktur (lihat supabase/realtime-schema.sql):
 *
 *   fonts                    → foundry_fonts (+ kolom jadwal) + foundry_font_styles
 *                              + foundry_font_channels + foundry_licenses + foundry_royalties
 *   font_releases_and_xray   → foundry_releases
 *   marketing_kits           → foundry_marketing_kits (metadata + listing marketplace)
 *   market_metrics_monthly   → foundry_market_metrics
 *   handover_notes           → foundry_handover_notes
 *   jobs                     → foundry_jobs
 *   prefs bersama            → foundry_workspace_settings (key/value)
 *
 * Aturan round-trip: setiap field yang punya kolom bertipe ditulis ke kolomnya bila nilainya
 * cocok dengan tipe; bila tidak cocok (data lama/aneh) kolom diisi null dan nilai aslinya
 * disimpan di `extra` (jsonb) — begitu juga field yang tidak dikenal. Saat dibaca, `extra`
 * menimpa kolom, sehingga compose(decompose(record)) ≡ record (null ≡ tidak ada).
 */
import { DB_TABLES } from './realtimeDefs.js';

// ---------------------------------------------------------------------------
// Spesifikasi kolom: [field record, tipe, nama kolom (opsional, default = field)]
// Tipe: text | num | int | bool | ts | date | json | text[]
// ---------------------------------------------------------------------------
const TS = [
  ['created_at', 'ts'],
  ['updated_at', 'ts'],
];

const SPECS = {
  [DB_TABLES.fonts]: {
    entity: 'fonts',
    cols: [
      ['tracking_code', 'text'],
      ['name', 'text'],
      ['family_name', 'text'],
      ['category', 'text'],
      ['mood_tags', 'text[]'],
      ['stage_status', 'text'],
      ['designer', 'text'],
      ['current_version', 'text'],
      ['latest_release_id', 'text'],
      ['has_binary', 'bool'],
      ['description', 'text'],
      ['glyph_coverage', 'json'],
      ['release_checklist', 'json'],
      ['target_launch_date', 'date'],
      ['qc_pass_date', 'date'],
      ['update_date', 'date'],
      ...TS,
    ],
  },
  [DB_TABLES.styles]: {
    child: 'styles',
    cols: [
      ['name', 'text'],
      ['weight', 'num'],
      ['italic', 'bool'],
      ['width', 'text'],
      ['tags', 'text[]'],
      ['is_variable', 'bool'],
      ['source', 'text'],
      ['detected', 'json'],
      ['binary_key', 'text'],
      ['file_name', 'text'],
      ['format', 'text'],
      ['postscript_name', 'text'],
      ['latest_release_id', 'text'],
      ['xray_status', 'text'],
    ],
  },
  [DB_TABLES.channels]: {
    child: 'channels',
    cols: [
      ['preset_key', 'text'],
      ['name', 'text'],
      ['group', 'text', 'channel_group'],
      ['status', 'text'],
      ['scheduled_date', 'date'],
      ['live_date', 'date'],
      ['url', 'text'],
      ['sku', 'text'],
      ['notes', 'text'],
    ],
  },
  [DB_TABLES.licenses]: {
    child: 'licenses',
    adminOnly: true,
    cols: [
      ['client', 'text'],
      ['type', 'text', 'license_type'],
      ['scopes', 'text[]'],
      ['fee', 'num'],
      ['currency', 'text'],
      ['start_date', 'date'],
      ['end_date', 'date'],
      ['invoice_status', 'text'],
      ['handover_status', 'text'],
      ['contract_ref', 'text'],
      ['note', 'text'],
      ...TS,
    ],
  },
  [DB_TABLES.royalties]: {
    child: 'royalties',
    adminOnly: true,
    cols: [
      ['period', 'text'],
      ['channel', 'text'],
      ['units', 'num'],
      ['amount', 'num'],
      ['currency', 'text'],
      ['status', 'text'],
      ['note', 'text'],
      ...TS,
    ],
  },
  [DB_TABLES.releases]: {
    entity: 'font_releases_and_xray',
    cols: [
      ['font_id', 'text'],
      ['tracking_code', 'text'],
      ['style_id', 'text'],
      ['style_name', 'text'],
      ['version', 'text'],
      ['file_name', 'text'],
      ['file_size', 'num'],
      ['format', 'text'],
      ['xray_status', 'text'],
      ['xray_report', 'json'],
      ['released_at', 'ts'],
      ['source', 'text'],
      ['notes', 'text'],
      ...TS,
    ],
  },
  [DB_TABLES.kits]: {
    entity: 'marketing_kits',
    cols: [
      ['font_id', 'text'],
      ['release_id', 'text'],
      ['tech_facts', 'json'],
      ['copy_drafts', 'json'],
      ['status', 'text'],
      ['listing', 'json'],
      ...TS,
    ],
  },
  [DB_TABLES.metrics]: {
    entity: 'market_metrics_monthly',
    cols: [
      ['month', 'text'],
      ['font_id', 'text'],
      ['tracking_code', 'text'],
      ['marketplace', 'text'],
      ['views', 'num'],
      ['sales', 'num'],
      ['revenue', 'num'],
      ['source_file', 'text'],
      ...TS,
    ],
  },
  [DB_TABLES.notes]: {
    entity: 'handover_notes',
    cols: [
      ['font_id', 'text'],
      ['type', 'text', 'note_type'],
      ['author', 'text'],
      ['body', 'text'],
      ['resolved', 'bool'],
      ['related_job_id', 'text'],
      ['system', 'json'],
      ...TS,
    ],
  },
  [DB_TABLES.jobs]: {
    entity: 'jobs',
    cols: [
      ['type', 'text', 'job_type'],
      ['status', 'text'],
      ['font_id', 'text'],
      ['input', 'json'],
      ['result_ref', 'text'],
      ['error', 'text'],
      ['started_at', 'ts'],
      ['finished_at', 'ts'],
      ...TS,
    ],
  },
};

export const TABLE_SPECS = SPECS;
/** Tabel anak dari record font (PK komposit font_id + id). */
export const CHILD_TABLES = Object.keys(SPECS).filter((t) => SPECS[t].child);
/** Tabel entitas biasa (PK id), termasuk foundry_fonts. */
export const ENTITY_TABLES = Object.keys(SPECS).filter((t) => SPECS[t].entity);
/** entitas → tabel. */
export const ENTITY_TABLE = Object.fromEntries(ENTITY_TABLES.map((t) => [SPECS[t].entity, t]));
/** Kolom metadata server — tidak pernah menjadi bagian record. */
export const META_COLUMNS = ['client_id', 'updated_by', 'server_updated_at', 'extra', 'font_id', 'position'];

const SCHEDULE_KEYS = ['target_launch_date', 'qc_pass_date', 'update_date'];
const FONT_NESTED = ['styles', 'channels', 'ledger', 'schedule'];

// ---------------------------------------------------------------------------
// Koersi nilai
// ---------------------------------------------------------------------------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Normalisasi timestamp server ("…+00:00", mikrodetik) → ISO JS ("…Z"). */
export function normTs(v) {
  if (v == null || v === '') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** @returns {[boolean, any]} [cocok dengan tipe kolom, nilai kolom] */
function coerce(type, v) {
  if (v === undefined || v === null) return [true, null];
  switch (type) {
    case 'text':
      return typeof v === 'string' ? [true, v] : [false, null];
    case 'num':
      return typeof v === 'number' && Number.isFinite(v) ? [true, v] : [false, null];
    case 'int':
      return Number.isInteger(v) ? [true, v] : [false, null];
    case 'bool':
      return typeof v === 'boolean' ? [true, v] : [false, null];
    case 'ts':
      // Hanya bila round-trip persis (string ISO dari JS); selain itu simpan apa adanya di extra.
      return typeof v === 'string' && normTs(v) === v ? [true, v] : [false, null];
    case 'date':
      return typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()) ? [true, v] : [false, null];
    case 'text[]':
      return Array.isArray(v) && v.every((x) => typeof x === 'string') ? [true, v] : [false, null];
    case 'json':
      return [true, jsonSafe(v)];
    default:
      return [false, null];
  }
}

/** Nilai kolom dari server → nilai record. */
function fromCol(type, v) {
  if (v === undefined || v === null) return null;
  if (type === 'ts') return normTs(v);
  if (type === 'num' || type === 'int') {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : null;
  }
  if (type === 'date') return String(v).slice(0, 10);
  return v;
}

/** Buang undefined/fungsi (sama seperti JSON.stringify). */
function jsonSafe(v) {
  if (v === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(v));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Perbandingan stabil (urutan kunci & null ≡ tidak ada diabaikan)
// ---------------------------------------------------------------------------
export function stable(v) {
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stable(x))).join(',')}]`;
  if (isPlain(v)) {
    const keys = Object.keys(v)
      .filter((k) => v[k] !== undefined && v[k] !== null)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  }
  if (v === undefined) return 'null';
  if (typeof v === 'number' && !Number.isFinite(v)) return 'null';
  return JSON.stringify(v);
}

export const same = (a, b) => stable(a) === stable(b);

// ---------------------------------------------------------------------------
// Record ⇄ baris generik
// ---------------------------------------------------------------------------
/**
 * @param {string} table
 * @param {object} record
 * @param {string[]} [omit]  field record yang ditangani terpisah (mis. styles)
 */
export function toRow(table, record, omit = []) {
  const spec = SPECS[table];
  const row = { id: String(record.id) };
  const extra = {};
  const known = new Set(['id', ...omit]);
  for (const [field, type, col = field] of spec.cols) {
    known.add(field);
    const [ok, val] = coerce(type, record[field]);
    row[col] = val;
    if (!ok) extra[field] = jsonSafe(record[field]);
  }
  for (const [k, v] of Object.entries(record)) {
    if (known.has(k) || v === undefined) continue;
    extra[k] = jsonSafe(v);
  }
  row.extra = Object.keys(extra).length ? extra : null;
  return row;
}

/** Baris server → record (kolom meta & anak dibuang). */
export function fromRow(table, row) {
  const spec = SPECS[table];
  const rec = { id: row.id };
  for (const [field, type, col = field] of spec.cols) rec[field] = fromCol(type, row[col]);
  if (isPlain(row.extra)) Object.assign(rec, row.extra);
  return rec;
}

/** Bentuk kanonik baris (untuk cache & perbandingan) — tanpa kolom meta server. */
export function canonRow(table, row) {
  const spec = SPECS[table];
  const out = toRow(table, fromRow(table, row));
  if (spec.child) {
    out.font_id = String(row.font_id);
    out.position = Number.isFinite(Number(row.position)) ? Number(row.position) : 0;
  }
  return out;
}

export const sameRow = (a, b) => same(a, b);

/** Kunci cache satu baris. */
export const rowKey = (table, row) => (SPECS[table]?.child ? `${row.font_id}\u0000${row.id}` : String(row.id));

// ---------------------------------------------------------------------------
// Font: pecah & susun
// ---------------------------------------------------------------------------
/**
 * Pecah record font menjadi baris per tabel.
 * @param {object} font
 * @param {{ledger?: boolean}} [opts]  ledger=false → tabel lisensi/royalti tidak disentuh
 * @returns {Record<string, object[]>}
 */
export function decomposeFont(font, { ledger = true } = {}) {
  const flat = { ...font };
  for (const k of FONT_NESTED) delete flat[k];
  const sch = font.schedule;
  const schedOk = isPlain(sch) && Object.keys(sch).every((k) => SCHEDULE_KEYS.includes(k)) && SCHEDULE_KEYS.every((k) => coerce('date', sch[k])[0]);
  if (schedOk) for (const k of SCHEDULE_KEYS) flat[k] = sch[k] ?? null;
  const fontRow = toRow(DB_TABLES.fonts, flat, FONT_NESTED);
  if (!schedOk && sch !== undefined) fontRow.extra = { ...(fontRow.extra ?? {}), schedule: jsonSafe(sch) };

  const child = (table, list) =>
    (Array.isArray(list) ? list : [])
      .filter((x) => isPlain(x) && x.id != null && x.id !== '')
      .map((x, i) => ({ ...toRow(table, x), font_id: String(font.id), position: i }));

  const out = {
    [DB_TABLES.fonts]: [fontRow],
    [DB_TABLES.styles]: child(DB_TABLES.styles, font.styles),
    [DB_TABLES.channels]: child(DB_TABLES.channels, font.channels),
  };
  // Bentuk non-standar (bukan array) disimpan utuh di extra agar tidak hilang.
  for (const k of ['styles', 'channels']) if (font[k] !== undefined && !Array.isArray(font[k])) fontRow.extra = { ...(fontRow.extra ?? {}), [k]: jsonSafe(font[k]) };
  if (ledger) {
    const l = isPlain(font.ledger) ? font.ledger : {};
    out[DB_TABLES.licenses] = child(DB_TABLES.licenses, l.licenses);
    out[DB_TABLES.royalties] = child(DB_TABLES.royalties, l.royalties);
    const rest = isPlain(font.ledger) ? Object.keys(font.ledger).filter((k) => k !== 'licenses' && k !== 'royalties') : [];
    if (rest.length) fontRow.extra = { ...(fontRow.extra ?? {}), ledger_extra: jsonSafe(Object.fromEntries(rest.map((k) => [k, font.ledger[k]]))) };
  }
  return out;
}

const byPosition = (a, b) => a.position - b.position || String(a.id).localeCompare(String(b.id));

/**
 * Susun record font dari baris tabel.
 * @param {object} fontRow  baris foundry_fonts (kanonik)
 * @param {{styles?: object[], channels?: object[], licenses?: object[], royalties?: object[]}} children
 * @param {{ledger?: boolean}} [opts]
 */
export function composeFont(fontRow, children = {}, { ledger = true } = {}) {
  const rec = fromRow(DB_TABLES.fonts, fontRow);
  const extra = isPlain(fontRow.extra) ? fontRow.extra : {};
  // Jadwal: 3 kolom date → objek `schedule` (bentuk non-standar sudah dipulihkan dari extra oleh fromRow).
  if (!('schedule' in extra)) rec.schedule = Object.fromEntries(SCHEDULE_KEYS.map((k) => [k, rec[k] ?? null]));
  for (const k of SCHEDULE_KEYS) delete rec[k];
  const kids = (table, list) => (list ?? []).slice().sort(byPosition).map((r) => fromRow(table, r));
  rec.styles = 'styles' in extra ? extra.styles : kids(DB_TABLES.styles, children.styles);
  rec.channels = 'channels' in extra ? extra.channels : kids(DB_TABLES.channels, children.channels);
  if (ledger) {
    const licenses = kids(DB_TABLES.licenses, children.licenses);
    const royalties = kids(DB_TABLES.royalties, children.royalties);
    const ledgerExtra = isPlain(extra.ledger_extra) ? extra.ledger_extra : null;
    if (licenses.length || royalties.length || ledgerExtra) rec.ledger = { ...(ledgerExtra ?? {}), royalties, licenses };
  }
  delete rec.ledger_extra;
  return rec;
}

// ---------------------------------------------------------------------------
// Entitas biasa
// ---------------------------------------------------------------------------
export const decomposeRecord = (entity, record, opts) =>
  entity === 'fonts' ? decomposeFont(record, opts) : { [ENTITY_TABLE[entity]]: [toRow(ENTITY_TABLE[entity], record)] };

export const composeRecord = (entity, row, children, opts) => (entity === 'fonts' ? composeFont(row, children, opts) : fromRow(ENTITY_TABLE[entity], row));

// ---------------------------------------------------------------------------
// Merge 3 arah (per field tingkat atas)
// ---------------------------------------------------------------------------
/**
 * Gabungkan perubahan remote ke record lokal yang masih punya perubahan belum terkirim.
 * Field yang diubah lokal (lokal ≠ base) dipertahankan; sisanya mengikuti remote.
 * @param {object|null} base    keadaan server saat perubahan lokal dimulai
 * @param {object} local
 * @param {object} remote
 */
export function mergeRecord(base, local, remote) {
  if (!base) return { ...remote, ...local };
  const out = { ...remote };
  const keys = new Set([...Object.keys(local), ...Object.keys(base)]);
  for (const k of keys) {
    if (k === 'id' || k === 'created_at') continue;
    if (!same(local[k], base[k])) {
      if (local[k] === undefined) delete out[k];
      else out[k] = local[k];
    }
  }
  // updated_at = yang terbaru dari kedua sisi.
  out.updated_at = String(local.updated_at ?? '') > String(remote.updated_at ?? '') ? local.updated_at : remote.updated_at;
  return out;
}
