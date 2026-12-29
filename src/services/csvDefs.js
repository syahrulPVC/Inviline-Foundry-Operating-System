/**
 * Definisi murni (tanpa storage) untuk Export / Import CSV terstruktur —
 * dipakai csvService, panel UI, dan scripts/check-i18n.mjs.
 *
 * Setiap dataset = satu "tabel" CSV. Kolom punya tipe (validasi impor), flag
 * `readonly` (hanya diekspor, diabaikan saat impor) dan `aliases` (nama header lain
 * yang diterima). `headerRules` = daftar grup kolom; minimal satu kolom per grup wajib ada.
 */
import { STAGE_STATUS } from '../data/schema.js';
import { CHANNEL_GROUPS, CHANNEL_STATUS } from '../data/channelPresets.js';
import { CURRENCIES, ROYALTY_STATUS, LICENSE_TYPES, LICENSE_SCOPES, INVOICE_STATUS, HANDOVER_STATUS } from './ledgerDefs.js';

export const CSV_FILE_LIMIT = 5 * 1024 * 1024;
export const CSV_ROW_LIMIT = 5000;

/** Mode impor aman — tidak ada mode yang menghapus data. */
export const CSV_MODES = ['upsert', 'create', 'update'];
/** Sel kosong saat update: `keep` = field lama dipertahankan, `clear` = field dikosongkan. */
export const CSV_EMPTY_POLICIES = ['keep', 'clear'];
export const CSV_ROW_ACTIONS = ['create', 'update', 'unchanged', 'skip', 'error'];
export const CSV_SKIP_REASONS = ['EXISTS', 'MISSING'];
export const CSV_COLUMN_TYPES = ['id', 'string', 'text', 'enum', 'int', 'number', 'bool', 'date', 'period', 'multi'];

/** Kode error file & baris → kunci i18n `csv.err_<code>`. */
export const CSV_ERRORS = [
  // tingkat file
  'NOT_CSV',
  'FILE_TOO_LARGE',
  'EMPTY_FILE',
  'NO_ROWS',
  'TOO_MANY_ROWS',
  'UNTERMINATED_QUOTE',
  'HEADER_MISSING',
  'HEADER_DUPLICATE',
  'NO_PERMISSION',
  'UNKNOWN_DATASET',
  // tingkat baris
  'RELEASE_BLOCKED',
  'REQUIRED',
  'TOO_LONG',
  'TOO_MANY_VALUES',
  'INVALID_ID',
  'INVALID_ENUM',
  'INVALID_NUMBER',
  'OUT_OF_RANGE',
  'INVALID_BOOL',
  'INVALID_DATE',
  'INVALID_PERIOD',
  'INVALID_URL',
  'DATE_ORDER',
  'TRACKING_FORMAT',
  'TRACKING_TAKEN',
  'FONT_NOT_FOUND',
  'FONT_REF_CONFLICT',
  'FONT_MISMATCH',
  'STYLE_NOT_FOUND',
  'NAME_TAKEN',
  'DUPLICATE_ROW',
  'EXTRA_CELLS',
];

const FONT_REF = [
  { key: 'font_id', type: 'id' },
  { key: 'tracking_code', type: 'string', max: 20 },
];

/**
 * Dataset CSV. `admin: true` → hanya peran dengan aksi `ledger` (admin) yang boleh
 * ekspor/impor (sama dengan hak akses modul Ledger).
 */
export const CSV_DATASETS = [
  {
    id: 'fonts',
    columns: [
      { key: 'font_id', type: 'id', aliases: ['id'] },
      { key: 'tracking_code', type: 'string', max: 20, aliases: ['code', 'kode'] },
      { key: 'name', type: 'string', max: 120, requiredOnCreate: true, aliases: ['font_name', 'nama'] },
      { key: 'family_name', type: 'string', max: 120 },
      { key: 'category', type: 'string', max: 40, aliases: ['kategori'] },
      { key: 'stage_status', type: 'enum', values: STAGE_STATUS, aliases: ['status', 'stage'] },
      { key: 'designer', type: 'string', max: 120 },
      { key: 'current_version', type: 'string', max: 40, aliases: ['version', 'versi'] },
      { key: 'mood_tags', type: 'multi', max: 40, aliases: ['tags', 'mood'] },
      { key: 'description', type: 'text', max: 5000, aliases: ['deskripsi'] },
      { key: 'target_launch_date', type: 'date' },
      { key: 'qc_pass_date', type: 'date' },
      { key: 'update_date', type: 'date' },
      { key: 'has_demo', type: 'bool', aliases: ['demo_font', 'demo'] },
      { key: 'asset_url', type: 'url', max: 500, aliases: ['link_folder_asset', 'asset_folder'] },
      { key: 'thumbnail_url', type: 'url', max: 500, aliases: ['thumbnail'] },
      { key: 'style_count', type: 'int', readonly: true },
      { key: 'updated_at', type: 'string', readonly: true },
    ],
    headerRules: [['font_id', 'tracking_code', 'name']],
  },
  {
    id: 'styles',
    columns: [
      ...FONT_REF,
      { key: 'style_id', type: 'id' },
      { key: 'style_name', type: 'string', max: 80, requiredOnCreate: true, aliases: ['style'] },
      { key: 'weight', type: 'int', min: 1, max: 1000 },
      { key: 'italic', type: 'bool' },
      { key: 'width', type: 'string', max: 40 },
      { key: 'tags', type: 'multi', max: 40 },
      { key: 'is_variable', type: 'bool', aliases: ['variable'] },
      { key: 'postscript_name', type: 'string', max: 120 },
      { key: 'source', type: 'string', readonly: true },
      { key: 'file_name', type: 'string', readonly: true },
      { key: 'format', type: 'string', readonly: true },
      { key: 'xray_status', type: 'string', readonly: true },
    ],
    headerRules: [['font_id', 'tracking_code'], ['style_id', 'style_name']],
  },
  {
    id: 'channels',
    columns: [
      ...FONT_REF,
      { key: 'channel_id', type: 'id' },
      { key: 'preset_key', type: 'string', max: 40 },
      { key: 'channel_name', type: 'string', max: 80, requiredOnCreate: true, aliases: ['channel', 'marketplace'] },
      { key: 'group', type: 'enum', values: CHANNEL_GROUPS },
      { key: 'status', type: 'enum', values: CHANNEL_STATUS },
      { key: 'scheduled_date', type: 'date' },
      { key: 'live_date', type: 'date' },
      { key: 'url', type: 'url', max: 500 },
      { key: 'sku', type: 'string', max: 80 },
      { key: 'notes', type: 'text', max: 2000 },
    ],
    headerRules: [['font_id', 'tracking_code'], ['channel_id', 'preset_key', 'channel_name']],
  },
  {
    id: 'listing',
    columns: [
      ...FONT_REF,
      { key: 'display_title', type: 'string', max: 200 },
      { key: 'tagline', type: 'string', max: 300 },
      { key: 'short_desc', type: 'text', max: 1000 },
      { key: 'long_desc', type: 'text', max: 10000 },
      { key: 'pairing', type: 'text', max: 1000 },
      { key: 'bullets', type: 'multi', max: 300 },
      { key: 'tags', type: 'multi', max: 60, limit: 40 },
    ],
    headerRules: [['font_id', 'tracking_code']],
  },
  {
    id: 'releases',
    columns: [
      { key: 'release_id', type: 'id', aliases: ['id'] },
      ...FONT_REF,
      { key: 'style_id', type: 'id', createOnly: true },
      { key: 'style_name', type: 'string', max: 80, createOnly: true },
      { key: 'version', type: 'string', max: 40, requiredOnCreate: true },
      { key: 'released_at', type: 'date' },
      { key: 'notes', type: 'text', max: 2000 },
      { key: 'xray_status', type: 'string', readonly: true },
      { key: 'file_name', type: 'string', readonly: true },
      { key: 'file_size', type: 'int', readonly: true },
      { key: 'format', type: 'string', readonly: true },
      { key: 'source', type: 'string', readonly: true },
      { key: 'created_at', type: 'string', readonly: true },
    ],
    headerRules: [['release_id', 'font_id', 'tracking_code']],
  },
  {
    id: 'licenses',
    admin: true,
    columns: [
      { key: 'license_id', type: 'id', aliases: ['id'] },
      ...FONT_REF,
      { key: 'client', type: 'string', max: 120, requiredOnCreate: true, aliases: ['klien'] },
      { key: 'type', type: 'enum', values: LICENSE_TYPES },
      { key: 'scopes', type: 'multi', values: LICENSE_SCOPES },
      { key: 'fee', type: 'number', min: 0 },
      { key: 'currency', type: 'enum', values: CURRENCIES },
      { key: 'start_date', type: 'date' },
      { key: 'end_date', type: 'date' },
      { key: 'invoice_status', type: 'enum', values: INVOICE_STATUS },
      { key: 'handover_status', type: 'enum', values: HANDOVER_STATUS },
      { key: 'contract_ref', type: 'string', max: 80 },
      { key: 'note', type: 'text', max: 1000 },
    ],
    headerRules: [['font_id', 'tracking_code']],
  },
  {
    id: 'royalties',
    admin: true,
    columns: [
      { key: 'royalty_id', type: 'id', aliases: ['id'] },
      ...FONT_REF,
      { key: 'period', type: 'period', requiredOnCreate: true },
      { key: 'channel', type: 'string', max: 80, requiredOnCreate: true, aliases: ['marketplace'] },
      { key: 'units', type: 'int', min: 0 },
      { key: 'amount', type: 'number', min: 0 },
      { key: 'currency', type: 'enum', values: CURRENCIES },
      { key: 'status', type: 'enum', values: ROYALTY_STATUS },
      { key: 'note', type: 'text', max: 500 },
    ],
    headerRules: [['font_id', 'tracking_code']],
  },
];

export const CSV_DATASET_IDS = CSV_DATASETS.map((d) => d.id);
export const csvDataset = (id) => CSV_DATASETS.find((d) => d.id === id) ?? null;

/** Normalisasi nama header: huruf kecil, spasi/tanda hubung → `_`. */
export const normalizeHeader = (h) =>
  String(h ?? '')
    .replace(/^﻿/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-.]+/g, '_');
