/**
 * Konstanta murni Real-Time Database (Supabase PostgreSQL + Realtime).
 * Tanpa import browser — dipakai mesin sync, UI, `scripts/check-i18n.mjs`
 * dan `scripts/check-security.mjs`.
 *
 * Nama tabel di sini WAJIB sama dengan `supabase/realtime-schema.sql`.
 */

/** Tabel Postgres (schema public) yang disinkronkan real-time. */
export const DB_TABLES = Object.freeze({
  fonts: 'foundry_fonts',
  styles: 'foundry_font_styles',
  channels: 'foundry_font_channels',
  licenses: 'foundry_licenses',
  royalties: 'foundry_royalties',
  releases: 'foundry_releases',
  kits: 'foundry_marketing_kits',
  metrics: 'foundry_market_metrics',
  notes: 'foundry_handover_notes',
  jobs: 'foundry_jobs',
  settings: 'foundry_workspace_settings',
});

export const ALL_DB_TABLES = Object.freeze(Object.values(DB_TABLES));

/** Tabel konfigurasi server (anon_role) — TIDAK boleh diakses klien. */
export const CONFIG_TABLE = 'foundry_config';

/** Tabel ledger lisensi & royalti — khusus admin (baca & tulis). */
export const ADMIN_ONLY_TABLES = Object.freeze([DB_TABLES.licenses, DB_TABLES.royalties]);

/**
 * Preferensi yang menjadi data workspace bersama (tabel foundry_workspace_settings).
 * Preferensi lain (bahasa, sidebar, hologram, penulis catatan) tetap pribadi per browser.
 */
export const SHARED_PREF_KEYS = Object.freeze(['trend_radar', 'cannibal_reviews', 'release_policy']);

/** Kunci pengaturan khusus admin (penanda migrasi satu kali). */
export const MIGRATION_KEY = '__migration';

/** Status koneksi database → kunci i18n `realtime.state_<id>` & `realtime.badge_<id>`. */
export const REALTIME_STATES = ['OFF', 'CONNECTING', 'SYNCING', 'LIVE', 'OFFLINE', 'ERROR'];

/** Kode error database → kunci i18n `realtime.err_<code>`. */
export const REALTIME_ERRORS = ['NETWORK', 'POLICY', 'SCHEMA_MISSING', 'NO_ACCESS', 'AUTH_NO_ROLE', 'INVALID_DATA', 'UNKNOWN'];

/** Sumber peran server → kunci i18n `realtime.source_<id>`. */
export const ROLE_SOURCES = ['JWT', 'ANON', 'NONE'];

/** Status migrasi satu kali → kunci i18n `realtime.migration_<id>`. */
export const MIGRATION_STATES = ['UNKNOWN', 'RUNNING', 'DONE', 'PENDING_ADMIN'];

/**
 * Cermin aturan RLS di sisi klien (dipakai mesin sync untuk melewati tabel yang
 * pasti ditolak, dan oleh check-security untuk membandingkan dengan SQL).
 * Penegakan sesungguhnya tetap di server (policy RLS).
 * @param {'admin'|'team'|null} role  peran efektif SERVER (hasil foundry_whoami)
 * @param {string} table
 * @param {'select'|'insert'|'update'|'delete'} op
 * @param {string} [key]  kunci pengaturan (untuk foundry_workspace_settings)
 */
export function canDb(role, table, op, key) {
  if (role === 'admin') return ALL_DB_TABLES.includes(table);
  if (role !== 'team') return false;
  if (!ALL_DB_TABLES.includes(table) || ADMIN_ONLY_TABLES.includes(table)) return false;
  if (table === DB_TABLES.settings) {
    if (op === 'select') return true;
    if (op === 'delete') return false;
    return key === undefined ? true : SHARED_PREF_KEYS.includes(key);
  }
  return true;
}
