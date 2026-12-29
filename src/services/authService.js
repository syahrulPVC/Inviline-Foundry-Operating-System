/**
 * Auth Service — sesi login Inviline Foundry OS.
 *
 * - Semua akun (Admin, Tim, Lead, Font Designer) masuk lewat Supabase Auth dengan email + password.
 *   Password diperiksa di server; tidak ada kredensial akun di kode, env `VITE_*`, maupun bundle.
 * - Peran TIDAK dipilih di form dan tidak dipercaya dari localStorage: roleService membacanya dari
 *   `public.user_roles` dan hasilnya hanya disimpan di memori (`verified`).
 * - Sesi disimpan di key terpisah `inviline.auth.session`, BUKAN lewat storageService: tidak ikut
 *   backup JSON dan tidak terhapus oleh "Reset data".
 * - Akun demo lokal (LOCAL_ACCOUNTS) hanya ada di `npm run dev` / skrip uji TANPA Supabase; build
 *   produksi membuang cabang ini. Build produksi tanpa Supabase tidak bisa dimasuki.
 */
import { getSupabase, isSupabaseConfigured } from '../lib/supabase.js';

export const SESSION_KEY = 'inviline.auth.session';
/** Peran sesi aplikasi → kunci i18n `auth.role_<id>`, `auth.badge_role_<id>`, … */
export const ROLES = ['admin', 'team', 'font_designer', 'convert'];
/** Kode error login → kunci i18n `auth.err_<CODE>`. */
export const AUTH_ERRORS = ['ID_REQUIRED', 'PASSWORD_REQUIRED', 'INVALID_CREDENTIALS', 'RATE_LIMITED', 'NOT_CONFIGURED', 'NETWORK'];
/** Cara login yang tersedia → kunci i18n `auth.env_source_<id>`. */
export const AUTH_SOURCES = ['SUPABASE', 'LOCAL', 'NONE'];

const env = import.meta.env ?? {};
// `import.meta.env.DEV` ditulis statis agar cabang ini hilang dari build produksi. Node (skrip uji) tidak punya env Vite.
const LOCAL_ACCOUNTS =
  typeof import.meta.env === 'undefined' || import.meta.env.DEV
    ? [
        { role: 'admin', email: 'admin@inviline.local', password: 'inviline-foundry' },
        { role: 'team', email: 'team@inviline.local', password: 'inviline-team' },
      ]
    : [];
const localLogin = () => LOCAL_ACCOUNTS.length > 0 && !isSupabaseConfigured();

/** Info lingkungan untuk layar cover — hanya status, tanpa identitas akun. */
export function getAuthEnvironment() {
  return {
    source: isSupabaseConfigured() ? 'SUPABASE' : localLogin() ? 'LOCAL' : 'NONE',
    mode: env.PROD ? 'PRODUCTION' : 'DEVELOPMENT',
  };
}

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;
const clean = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

/**
 * Kontak admin untuk panel bantuan login (opsional, dari env). Nilai yang tidak valid diabaikan.
 * Tampil ke publik di halaman login, jadi jangan isi dengan email login akun mana pun.
 * @returns {{ name: string, email: string|null, url: string|null }}
 */
export function getAdminContact() {
  const name = clean(env.VITE_ADMIN_CONTACT_NAME, 80);
  let email = clean(env.VITE_ADMIN_CONTACT_EMAIL).toLowerCase();
  if (!EMAIL_RE.test(email)) email = null;
  let url = clean(env.VITE_ADMIN_CONTACT_URL, 300);
  try {
    url = url && ['https:', 'http:'].includes(new URL(url).protocol) ? new URL(url).href : null;
  } catch {
    url = null;
  }
  return { name, email, url };
}

export class AuthError extends Error {
  constructor(code, params) {
    super(code);
    this.code = code;
    this.params = params;
  }
}

// ---- Penyimpanan sesi
function store() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readSession() {
  try {
    const s = JSON.parse(store()?.getItem(SESSION_KEY) ?? 'null');
    if (!s || typeof s.email !== 'string' || typeof s.signedInAt !== 'string') return null;
    if (s.source === 'SUPABASE' && isSupabaseConfigured() && typeof s.userId === 'string') return unverified(s);
    const local = s.source === 'LOCAL' && localLogin() && LOCAL_ACCOUNTS.find((a) => a.email === s.email);
    return local ? localSession(local, s.signedInAt) : null;
  } catch {
    return null;
  }
}

/** Sesi Supabase sebelum peran dibaca dari server = hak terendah; modul belum dirender. */
function unverified({ email, userId, signedInAt }) {
  return { source: 'SUPABASE', email, userId, signedInAt, role: 'font_designer', foundryRole: null, verified: false };
}
function localSession({ email, role }, signedInAt) {
  return { source: 'LOCAL', email, role, foundryRole: null, signedInAt, verified: true };
}

let current = readSession();
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn(current));

export function getSession() {
  return current;
}

/** Berlangganan perubahan sesi (login/logout, termasuk dari tab lain). */
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== SESSION_KEY && e.key !== null) return;
    current = readSession();
    emit();
  });
}

// ---- Login / logout
function start(session) {
  current = session;
  try {
    const { source, email, userId, signedInAt } = session;
    store()?.setItem(SESSION_KEY, JSON.stringify({ source, email, userId, signedInAt }));
  } catch {
    /* penyimpanan penuh/diblokir: sesi tetap aktif di memori untuk tab ini */
  }
  emit();
  return current;
}

/** Login akun demo — hanya pengembangan lokal tanpa Supabase (lihat LOCAL_ACCOUNTS). */
export function loginLocal({ id, password }) {
  if (!localLogin()) throw new AuthError('NOT_CONFIGURED');
  const account = LOCAL_ACCOUNTS.find((a) => a.email === String(id).trim().toLowerCase() && a.password === password);
  if (!account) throw new AuthError('INVALID_CREDENTIALS');
  return start(localSession(account, new Date().toISOString()));
}

function mapAuthError(error) {
  if (error.status === 429) return new AuthError('RATE_LIMITED');
  return new AuthError(!error.status || error.status >= 500 ? 'NETWORK' : 'INVALID_CREDENTIALS');
}

/**
 * Login dengan email + password lewat Supabase Auth. Peran ditentukan roleService dari
 * `user_roles` setelah sesi dibuat. Melempar AuthError (code ∈ AUTH_ERRORS).
 */
export async function login({ id, password }) {
  const email = String(id ?? '').trim();
  if (!email) throw new AuthError('ID_REQUIRED');
  if (!String(password ?? '')) throw new AuthError('PASSWORD_REQUIRED');
  if (!isSupabaseConfigured()) return loginLocal({ id: email, password });
  const client = await getSupabase();
  if (!client) throw new AuthError('NETWORK');
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw mapAuthError(error);
  return start(unverified({ email: data.user.email ?? email, userId: data.user.id, signedInAt: new Date().toISOString() }));
}

/**
 * Terapkan peran hasil server ke sesi yang sama (memori saja; dipanggil roleService).
 * `roleError` = tabel peran tidak bisa dibaca, sesi memakai peran fallback.
 */
export function applyServerRole(session, { role, foundryRole, roleError = false }) {
  if (current !== session) return;
  current = { ...session, role, foundryRole, roleError, verified: true };
  emit();
}

export function logout() {
  current = null;
  try {
    store()?.removeItem(SESSION_KEY);
  } catch {
    /* abaikan */
  }
  emit();
}

const authService = { getSession, subscribe, login, logout, getAuthEnvironment, getAdminContact };
export default authService;
