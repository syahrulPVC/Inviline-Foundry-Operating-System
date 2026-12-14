/**
 * Klien Supabase terpusat untuk Inviline Foundry OS: Real-Time Database (PostgreSQL +
 * Realtime Postgres Changes, lihat src/lib/realtimeSync.js) dan Storage (file biner).
 *
 * Membaca konfigurasi publik dari env Vite:
 *  - VITE_SUPABASE_URL       URL proyek (https://<ref>.supabase.co)
 *  - VITE_SUPABASE_ANON_KEY  anon / publishable key — AMAN dibundel ke klien
 *  - VITE_SUPABASE_BUCKET    nama bucket (default `inviline-foundry`)
 *
 * Kunci `service_role` / `sb_secret_…` TIDAK BOLEH dipakai di frontend: bila
 * terdeteksi, klien menolak terhubung dan aplikasi tetap memakai fallback lokal.
 * Paket `@supabase/supabase-js` dimuat lazy — tidak ikut bundle awal bila
 * Supabase tidak dikonfigurasi.
 */

/** @typedef {'SUPABASE' | 'LOCAL'} StorageBackend */
/** @typedef {'NOT_CONFIGURED' | 'UNSAFE_KEY' | 'INVALID_URL' | null} ConfigIssue */

export const DEFAULT_BUCKET = 'inviline-foundry';
/** Key localStorage sesi Supabase Auth (terpisah dari `inviline.v1.*`, tidak ikut backup). */
export const AUTH_STORAGE_KEY = 'inviline.sb.auth';
/** Backend & masalah konfigurasi → kunci i18n `storage.badge_*`, `storage.backend_*`, `storage.issue_*`. */
export const STORAGE_BACKENDS = ['SUPABASE', 'LOCAL'];
export const STORAGE_ISSUES = ['NOT_CONFIGURED', 'UNSAFE_KEY', 'INVALID_URL'];

const env = import.meta.env ?? {};
const clean = (v) => (typeof v === 'string' ? v.trim() : '');

/** Deteksi kunci rahasia (service_role JWT atau secret key format baru). */
export function isSecretKey(key) {
  if (!key) return false;
  if (/^sb_secret_/i.test(key)) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const json = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return json?.role === 'service_role';
  } catch {
    return false;
  }
}

function readConfig() {
  const url = clean(env.VITE_SUPABASE_URL);
  const anonKey = clean(env.VITE_SUPABASE_ANON_KEY);
  const bucket = clean(env.VITE_SUPABASE_BUCKET) || DEFAULT_BUCKET;
  /** @type {ConfigIssue} */
  let issue = null;
  if (!url || !anonKey) issue = 'NOT_CONFIGURED';
  else if (isSecretKey(anonKey)) issue = 'UNSAFE_KEY';
  else if (!/^https?:\/\/[^\s/]+/i.test(url)) issue = 'INVALID_URL';
  return Object.freeze({ url: issue ? '' : url, anonKey: issue ? '' : anonKey, bucket, issue });
}

export const supabaseConfig = readConfig();

/** @returns {boolean} true bila URL + anon key valid tersedia. */
export const isSupabaseConfigured = () => supabaseConfig.issue === null;

/** @returns {StorageBackend} */
export const storageBackend = () => (isSupabaseConfigured() ? 'SUPABASE' : 'LOCAL');

/** Host proyek untuk ditampilkan di UI (tanpa kunci). */
export function supabaseHost() {
  try {
    return supabaseConfig.url ? new URL(supabaseConfig.url).host : '';
  } catch {
    return '';
  }
}

let clientPromise = null;

/**
 * Klien Supabase (singleton, lazy). Mengembalikan null bila tidak dikonfigurasi
 * atau paket gagal dimuat — pemanggil wajib menangani fallback lokal.
 * @returns {Promise<import('@supabase/supabase-js').SupabaseClient | null>}
 */
export function getSupabase() {
  if (!isSupabaseConfigured()) return Promise.resolve(null);
  if (!clientPromise) {
    clientPromise = import('@supabase/supabase-js')
      .then(({ createClient }) =>
        createClient(supabaseConfig.url, supabaseConfig.anonKey, {
          // Login aplikasi tetap lewat gerbang Admin/Tim (authService). Bila user Supabase Auth
          // dengan email+password yang sama ada, realtimeSync ikut login agar RLS memakai peran
          // dari JWT (app_metadata.role). Sesi Auth disimpan terpisah dari data workspace.
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: AUTH_STORAGE_KEY },
          realtime: { params: { eventsPerSecond: 20 } },
        }),
      )
      .catch(() => {
        clientPromise = null;
        return null;
      });
  }
  return clientPromise;
}
