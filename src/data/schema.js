import { PRESET_CATEGORIES } from './categories.js';
/**
 * Skema entitas Inviline Foundry OS.
 *
 * Satu sumber kebenaran untuk bentuk data. Saat migrasi ke database tim
 * (mis. Postgres/Supabase), setiap entitas di sini = satu tabel, setiap
 * field = satu kolom. `id`, `created_at`, `updated_at` dikelola storageService.
 */

export const SCHEMA_VERSION = 2;
// v1 → v2: fonts mendapat `styles`, `schedule`, `channels`; release mendapat
// `style_id`/`style_name`; handover_notes mendapat `system` (pesan terstruktur).
// Migrasi otomatis: src/data/migrations.js

export const STAGE_STATUS = ['DRAFT', 'QC_PASSED', 'NEEDS_FIX', 'READY_FOR_MARKETING', 'PUBLISHED'];
/** Kategori preset (lihat src/data/categories.js); `fonts.category` juga menerima kategori kustom. */
export const STYLE_CATEGORIES = PRESET_CATEGORIES;
export const JOB_STATUS = ['QUEUED', 'RUNNING', 'DONE', 'FAILED'];
export const NOTE_TYPES = ['NOTE', 'QC_ALERT', 'HANDOVER'];

export const ENTITIES = {
  fonts: {
    label: 'Font Catalog',
    fields: {
      tracking_code: 'string — INV-001 dst. (unik)',
      name: 'string — nama tampilan',
      family_name: 'string|null — nama family dari file (hasil X-Ray)',
      category: `string — preset ${STYLE_CATEGORIES.join('|')} atau kategori kustom (≤ 40 karakter)`,
      mood_tags: 'string[]',
      stage_status: `enum ${STAGE_STATUS.join('|')}`,
      designer: 'string',
      current_version: 'string|null',
      latest_release_id: 'string|null → font_releases_and_xray.id',
      has_binary: 'boolean — minimal satu style punya file asli di IndexedDB lokal',
      description: 'string',
      styles: 'Style[] — anggota family (lihat STYLE_FIELDS)',
      schedule: '{ target_launch_date, qc_pass_date, update_date } — tanggal YYYY-MM-DD|null',
      has_demo: 'boolean|null — versi demo tersedia (Tabel Inventaris)',
      asset_url: 'string|null — link folder aset (Tabel Inventaris)',
      thumbnail_url: 'string|null — link gambar thumbnail (Tabel Inventaris)',
      channels: 'Channel[] — kanal marketplace & showcase (lihat CHANNEL_FIELDS)',
    },
  },
  font_releases_and_xray: {
    label: 'Release & X-Ray Log',
    fields: {
      font_id: 'string → fonts.id',
      tracking_code: 'string',
      style_id: 'string|null → fonts.styles[].id',
      style_name: 'string|null',
      version: 'string',
      file_name: 'string|null',
      file_size: 'number|null (byte)',
      format: 'enum TTF|OTF|WOFF2|null',
      xray_status: 'enum PASS|FAIL|PENDING',
      xray_report: 'object|null — ringkasan X-Ray (tanpa path glyph)',
      released_at: 'ISO date|null',
      source: 'enum UPLOAD|SEED|CSV — CSV = entri log yang ditambahkan lewat Import CSV (tanpa file)',
      notes: 'string',
    },
  },
  marketing_kits: {
    label: 'Marketing Kits',
    fields: {
      font_id: 'string → fonts.id',
      release_id: 'string|null → font_releases_and_xray.id',
      tech_facts: 'object — fakta teknis turunan dari X-Ray',
      copy_drafts: 'CopyDraft[] — { id, created_at, source claude|fallback, model, reason, created_by, created_by_role, fields { listing_title, description, caption, hashtags[], included[], alt_text } }, terbaru di depan (maks 10)',
      status: 'enum DRAFT|READY',
    },
  },
  market_metrics_monthly: {
    label: 'Market Metrics (bulanan)',
    fields: {
      month: 'string YYYY-MM',
      font_id: 'string|null → fonts.id',
      tracking_code: 'string',
      marketplace: 'string — preset_key kanal (mis. creative_market) atau nama kanal sendiri',
      product: 'string — nama produk di laporan kanal',
      kind: 'enum sales|traffic',
      currency: 'string|null — kode mata uang (khusus sales)',
      views: 'number',
      sales: 'number',
      revenue: 'number — sesuai currency',
      'gross, taxes, clicks, likes, downloads, refunds': 'number|null',
      licenses: 'object|null — { [nama lisensi di CSV]: { sales, revenue } }',
      no_font: 'true|null — user memilih produk ini tanpa font',
      parts: 'object — { [hash file]: { file, at, m, l } } asal angka per file impor',
      source_file: 'string — nama CSV terakhir',
    },
  },
  handover_notes: {
    label: 'Shared Notes & Handover',
    fields: {
      font_id: 'string|null → fonts.id',
      type: `enum ${NOTE_TYPES.join('|')}`,
      author: 'string',
      body: 'string',
      resolved: 'boolean',
      related_job_id: 'string|null → jobs.id',
      system: 'object|null — pesan sistem terstruktur (mis. XRAY_FAIL) agar bisa ditampilkan dalam bahasa UI',
    },
  },
  jobs: {
    label: 'Jobs (antrean worker)',
    fields: {
      type: 'enum FONT_XRAY|CSV_IMPORT|COPY_GENERATE',
      status: `enum ${JOB_STATUS.join('|')}`,
      font_id: 'string|null',
      input: 'object — metadata input (nama file, ukuran)',
      result_ref: 'string|null — id record hasil',
      error: 'string|null',
      started_at: 'ISO date|null',
      finished_at: 'ISO date|null',
    },
  },
};

export const ENTITY_NAMES = Object.keys(ENTITIES);

/** Objek tersemat di fonts.styles[] (calon tabel `font_styles`). */
export const STYLE_FIELDS = {
  id: 'string',
  name: 'string — nama tampilan style (Regular, Bold Italic, Outline, custom…)',
  weight: 'number 1–1000 (CSS/usWeightClass)',
  italic: 'boolean',
  width: 'enum Normal|Condensed|Extended|… (styleStandards.json)',
  tags: 'string[] — dekorasi/kategori style (Outline, Rounded, …)',
  is_variable: 'boolean',
  source: 'enum AUTO|MANUAL — MANUAL bila pengguna meng-override hasil deteksi',
  detected: 'object|null — hasil deteksi otomatis X-Ray terakhir (summary.style)',
  binary_key: 'string|null — kunci file di IndexedDB',
  file_name: 'string|null',
  format: 'enum TTF|OTF|WOFF2|null',
  postscript_name: 'string|null',
  latest_release_id: 'string|null',
  xray_status: 'enum PASS|FAIL|null',
};

/** Objek tersemat di fonts.channels[] (calon tabel `font_channels`). */
export const CHANNEL_FIELDS = {
  id: 'string',
  preset_key: 'string|null — kunci preset (channelPresets.js) atau null untuk kanal custom',
  name: 'string',
  group: 'enum MARKETPLACE|SHOWCASE',
  status: 'enum NOT_STARTED|IN_PROGRESS|SCHEDULED|LIVE|PAUSED',
  scheduled_date: 'YYYY-MM-DD|null',
  live_date: 'YYYY-MM-DD|null',
  url: 'string',
  sku: 'string',
  notes: 'string',
};

export const SCHEDULE_KEYS = ['target_launch_date', 'qc_pass_date', 'update_date'];
