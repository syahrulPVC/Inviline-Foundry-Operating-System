/**
 * Access Policy — hak akses per peran sesi (`admin` | `team` | `font_designer` | `convert`).
 *
 * - `admin`: akses penuh ke semua modul & aksi.
 * - `team` : modul kerja produksi, QC, cakupan glyph, distribusi & kesiapan rilis, plus
 *            preferensi pribadi (bahasa, pintasan), serta Import / Export CSV untuk dataset
 *            kerja (katalog, style, kanal, listing, rilis — tambah/update, tanpa hapus). Diblokir dari modul/aksi inti admin:
 *            Royalty Ledger, panel Backup & Data (pengaturan inti), reset data, dan
 *            export/import backup JSON, paket modul, maupun CSV Ledger.
 * - `font_designer`: hanya Guidelines, Pembaca Glyph, Setoran Saya, dan Hasil Deteksi; rute lain dialihkan.
 * - `convert`: hanya File AI (setoran yang sudah disetujui), sebatas melihat & mengunduh. Dijaga RLS di server.
 * - Antrean review setoran butuh peran foundry Lead/Admin dari `public.user_roles` (canReview).
 *
 * Satu sumber kebenaran untuk router (App.jsx), sidebar, dan tombol aksi di modul.
 */

/** Aksi khusus admin → kunci i18n `access.action_<id>`. */
export const ADMIN_ACTIONS = ['data_reset', 'data_backup', 'workspace_sync', 'ledger'];

/** View modul Sistem yang tetap terbuka untuk tim (preferensi pribadi). */
const TEAM_SYSTEM_VIEWS = ['settings', 'shortcuts', 'csv'];

/** Modul tujuan default saat tim diarahkan kembali dari rute khusus admin. */
export const TEAM_HOME = 'readiness';

/** Peran di `public.user_roles` (enum `foundry_role`). */
export const FOUNDRY_ROLES = ['font_designer', 'convert', 'reviewer', 'creative_director', 'admin'];
export const REVIEW_ROLES = ['reviewer', 'creative_director', 'admin'];
/** Satu-satunya modul untuk font_designer. Guidelines & Pembaca Glyph terbuka untuk semua peran. */
export const DESIGNER_MODULES = ['guidelines', 'reader', 'submissions', 'detections'];
const DESIGNER_ONLY = ['submissions', 'detections'];

export const canReview = (foundryRole) => REVIEW_ROLES.includes(foundryRole);
/** Peran tanpa data workspace: hanya melihat modulnya sendiri. */
export const isLimited = (role) => role === 'font_designer' || role === 'convert';
export const homeFor = (role) => (role === 'font_designer' ? 'guidelines' : role === 'convert' ? 'review' : 'control');

/** Peran foundry server → peran aplikasi. Peran tak dikenal / kosong → font_designer. */
export const appRoleOf = (foundryRole) => (foundryRole === 'admin' ? 'admin' : canReview(foundryRole) ? 'team' : foundryRole === 'convert' ? 'convert' : 'font_designer');

/** Rute setoran yang bukan untuk sesi ini dialihkan diam-diam (bukan layar "Perlu Akses Admin"). */
export const isScopedModule = (mod) => mod === 'review' || DESIGNER_ONLY.includes(mod);

export const isAdmin = (role) => role === 'admin';

/** Apakah rute { mod, view } khusus admin (tanpa melihat peran)? */
export function isAdminRoute({ mod, view = null }) {
  if (mod === 'ledger') return true;
  // Modul Sistem tanpa view / view backup = panel Backup & Data (default modul).
  if (mod === 'system') return !TEAM_SYSTEM_VIEWS.includes(view);
  return false;
}

export function canAccessRoute(role, route, foundryRole = null) {
  if (role === 'font_designer') return DESIGNER_MODULES.includes(route.mod);
  if (role === 'convert') return route.mod === 'review';
  if (route.mod === 'review') return canReview(foundryRole);
  if (DESIGNER_ONLY.includes(route.mod)) return false;
  return isAdmin(role) || !isAdminRoute(route);
}

export function canDo(role, action) {
  return isAdmin(role) || (!isLimited(role) && !ADMIN_ACTIONS.includes(action));
}
