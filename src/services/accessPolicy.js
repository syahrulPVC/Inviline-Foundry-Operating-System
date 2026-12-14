/**
 * Access Policy — hak akses per peran sesi (`admin` | `team`).
 *
 * - `admin`: akses penuh ke semua modul & aksi.
 * - `team` : modul kerja produksi, QC, cakupan glyph, distribusi & kesiapan rilis, plus
 *            preferensi pribadi (bahasa, pintasan), serta Import / Export CSV untuk dataset
 *            kerja (katalog, style, kanal, listing, rilis — tambah/update, tanpa hapus). Diblokir dari modul/aksi inti admin:
 *            Royalty Ledger, panel Backup & Data (pengaturan inti), reset data, dan
 *            export/import backup JSON, paket modul, maupun CSV Ledger.
 *
 * Satu sumber kebenaran untuk router (App.jsx), sidebar, dan tombol aksi di modul.
 */

/** Aksi khusus admin → kunci i18n `access.action_<id>`. */
export const ADMIN_ACTIONS = ['data_reset', 'data_backup', 'workspace_sync', 'ledger'];

/** View modul Sistem yang tetap terbuka untuk tim (preferensi pribadi). */
const TEAM_SYSTEM_VIEWS = ['settings', 'shortcuts', 'csv'];

/** Modul tujuan default saat tim diarahkan kembali dari rute khusus admin. */
export const TEAM_HOME = 'readiness';

export const isAdmin = (role) => role === 'admin';

/** Apakah rute { mod, view } khusus admin (tanpa melihat peran)? */
export function isAdminRoute({ mod, view = null }) {
  if (mod === 'ledger') return true;
  // Modul Sistem tanpa view / view backup = panel Backup & Data (default modul).
  if (mod === 'system') return !TEAM_SYSTEM_VIEWS.includes(view);
  return false;
}

export function canAccessRoute(role, route) {
  return isAdmin(role) || !isAdminRoute(route);
}

export function canDo(role, action) {
  return isAdmin(role) || !ADMIN_ACTIONS.includes(action);
}
