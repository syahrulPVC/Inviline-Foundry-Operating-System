/**
 * Auth Service — gerbang login Inviline Foundry OS (Fase 1, sisi klien) dengan DUA akun
 * terpisah: "Khusus Admin" (role `admin`) dan "Khusus Tim" (role `team`).
 *
 * - Admin: `VITE_ADMIN_EMAIL` & `VITE_ADMIN_PASSWORD`. Tim: `VITE_TEAM_EMAIL` & `VITE_TEAM_PASSWORD`
 *   (file `.env.local` atau Environment Variables di Vercel). Tiap akun memakai kredensial
 *   lokal (FALLBACK_ACCOUNTS) bila pasangan variabelnya tidak diisi lengkap. Kredensial apa pun
 *   (env maupun lokal) TIDAK pernah ditampilkan di layar login, panel bantuan, atau pesan error.
 * - Panel bantuan login mengarahkan pengguna untuk menghubungi admin; kontaknya opsional lewat
 *   `VITE_ADMIN_CONTACT_NAME`, `VITE_ADMIN_CONTACT_EMAIL`, `VITE_ADMIN_CONTACT_URL` (lihat getAdminContact).
 * - Peran sesi TIDAK dipilih bebas: peran ditentukan oleh akun yang cocok. Form login memilih
 *   jenis akun (tab Khusus Admin / Khusus Tim) dan kredensial dicocokkan HANYA dengan akun itu.
 * - Kredensial admin & tim wajib berbeda. Bila email keduanya sama (salah konfigurasi env),
 *   akun tim dinonaktifkan agar tim tidak pernah masuk dengan hak admin (dan sebaliknya).
 * - Sesi disimpan di key terpisah `inviline.auth.session` (localStorage), BUKAN lewat
 *   storageService: tidak ikut backup JSON dan tidak terhapus oleh "Reset data". Sesi hanya
 *   sah bila email-nya masih milik akun untuk peran tersebut (sesi lama/rusak → login ulang).
 *
 * - Akun foundry lain (mis. `font_designer`) masuk lewat Supabase Auth (`loginSupabase`). Untuk semua
 *   sesi, peran foundry dibaca dari `public.user_roles` oleh roleService; peran hasil server hanya
 *   disimpan di memori (`verified`), tidak pernah dipercaya dari localStorage.
 *
 * Catatan keamanan: variabel `VITE_*` ikut ter-bundle ke JavaScript klien, jadi gerbang
 * ini adalah pemisah akses ringan untuk tim, bukan pengganti autentikasi server.
 * Saat migrasi ke backend, ganti `login()` dengan panggilan API — kontrak fungsinya sama.
 */

import { getSupabase, isSupabaseConfigured } from '../lib/supabase.js';

export const SESSION_KEY = 'inviline.auth.session';
/** Peran sesi — urutan = urutan tab di form login. */
export const ROLES = ['admin', 'team'];
/** Tab login: akun env (ROLES) + akun Supabase Auth untuk font designer. */
export const LOGIN_TABS = [...ROLES, 'font_designer'];
/** Kode error login → kunci i18n `auth.err_<CODE>`. */
export const AUTH_ERRORS = ['ID_REQUIRED', 'PASSWORD_REQUIRED', 'ROLE_REQUIRED', 'INVALID_CREDENTIALS', 'WRONG_ACCOUNT', 'ACCOUNT_DISABLED', 'LOCKED', 'NOT_CONFIGURED', 'NETWORK'];

/** Kredensial lokal per peran — aman dipublikasikan, dipakai hanya bila env tidak diisi. */
export const FALLBACK_ACCOUNTS = Object.freeze({
  admin: Object.freeze({ email: 'admin@inviline.local', password: 'inviline-foundry' }),
  team: Object.freeze({ email: 'team@inviline.local', password: 'inviline-team' }),
});

/** Nama variabel environment per peran (dokumentasi/README — tidak ditampilkan di layar login). */
export const ENV_KEYS = Object.freeze({
  admin: Object.freeze({ email: 'VITE_ADMIN_EMAIL', password: 'VITE_ADMIN_PASSWORD' }),
  team: Object.freeze({ email: 'VITE_TEAM_EMAIL', password: 'VITE_TEAM_PASSWORD' }),
});

const MAX_ATTEMPTS = 5;
const LOCK_MS = 30_000;

const env = import.meta.env ?? {};
// Akses statis per variabel agar Vite bisa menggantinya saat build.
const RAW_ENV = {
  admin: { email: env.VITE_ADMIN_EMAIL, password: env.VITE_ADMIN_PASSWORD },
  team: { email: env.VITE_TEAM_EMAIL, password: env.VITE_TEAM_PASSWORD },
};

function resolveAccount(role) {
  const email = String(RAW_ENV[role].email ?? '').trim();
  const password = String(RAW_ENV[role].password ?? '');
  const usingEnv = Boolean(email && password);
  return {
    role,
    source: usingEnv ? 'ENV' : 'FALLBACK',
    email: usingEnv ? email : FALLBACK_ACCOUNTS[role].email,
    password: usingEnv ? password : FALLBACK_ACCOUNTS[role].password,
    disabled: false,
  };
}

const ACCOUNTS = { admin: resolveAccount('admin'), team: resolveAccount('team') };
// Admin & tim wajib berbeda: email sama (tanpa peduli huruf besar) → akun tim dimatikan.
const CONFLICT = ACCOUNTS.admin.email.toLowerCase() === ACCOUNTS.team.email.toLowerCase();
if (CONFLICT) ACCOUNTS.team.disabled = true;

/**
 * Info lingkungan untuk layar cover & panel bantuan. Hanya status — TIDAK menyertakan email,
 * username, password, maupun nama variabel kredensial akun mana pun.
 */
export function getAuthEnvironment() {
  const sources = new Set(ROLES.map((r) => ACCOUNTS[r].source));
  return {
    source: sources.size > 1 ? 'MIXED' : [...sources][0],
    mode: env.PROD ? 'PRODUCTION' : 'DEVELOPMENT',
    /** Peran yang akunnya sedang tidak bisa dipakai (mis. salah konfigurasi) — tanpa detail. */
    unavailable: ROLES.filter((r) => ACCOUNTS[r].disabled),
  };
}

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;
const clean = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

/**
 * Kontak admin untuk panel bantuan login (opsional, dari env). Nilai yang tidak valid diabaikan,
 * dan email kontak yang sama dengan email login akun mana pun TIDAK dipakai agar identitas login
 * tidak pernah tampil di halaman login.
 * @returns {{ name: string, email: string|null, url: string|null }}
 */
export function getAdminContact() {
  const name = clean(env.VITE_ADMIN_CONTACT_NAME, 80);
  let email = clean(env.VITE_ADMIN_CONTACT_EMAIL).toLowerCase();
  if (!EMAIL_RE.test(email) || ROLES.some((r) => ACCOUNTS[r].email.toLowerCase() === email)) email = null;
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

function isValidSession(s) {
  if (s?.source === 'SUPABASE') return typeof s.email === 'string' && typeof s.userId === 'string' && typeof s.signedInAt === 'string';
  if (!s || typeof s !== 'object' || !ROLES.includes(s.role) || typeof s.email !== 'string' || typeof s.signedInAt !== 'string') return false;
  const acc = ACCOUNTS[s.role];
  // Sesi harus milik akun peran tersebut (env berubah / role diubah manual → tidak sah).
  return !acc.disabled && s.email.toLowerCase() === acc.email.toLowerCase();
}

function readSession() {
  try {
    const raw = store()?.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!isValidSession(s)) return null;
    // Peran foundry selalu dibaca ulang dari server; sebelum itu sesi Supabase = hak terendah.
    return { ...s, role: s.source === 'SUPABASE' ? 'font_designer' : s.role, foundryRole: null, verified: false };
  } catch {
    return null;
  }
}

let current = readSession();
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn(current));

/**
 * Hook login berhasil — dipakai Real-Time Database untuk ikut login ke Supabase Auth
 * (email & password yang sama) agar RLS di server menegakkan peran. Password hanya
 * diteruskan di memori saat itu juga; tidak pernah disimpan oleh authService.
 */
const loginHooks = new Set();
export function onCredentialLogin(fn) {
  loginHooks.add(fn);
  return () => loginHooks.delete(fn);
}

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
let failures = 0;
let lockedUntil = 0;

/** Email lengkap atau username (bagian sebelum "@") — tidak peka huruf besar/kecil. */
function matchesId(input, account) {
  const id = input.trim().toLowerCase();
  const email = account.email.toLowerCase();
  return id === email || (email.includes('@') && id === email.split('@')[0]);
}

const matches = (account, id, password) => !account.disabled && matchesId(id, account) && password === account.password;

/**
 * Validasi + cocokkan kredensial dengan akun peran `role` ('admin' | 'team').
 * Melempar AuthError (code ∈ AUTH_ERRORS) atau mengembalikan sesi baru yang sudah disimpan.
 */
export function login({ id, password, role }) {
  const now = Date.now();
  if (lockedUntil > now) throw new AuthError('LOCKED', { seconds: Math.ceil((lockedUntil - now) / 1000) });
  if (!ROLES.includes(role)) throw new AuthError('ROLE_REQUIRED');
  if (!String(id ?? '').trim()) throw new AuthError('ID_REQUIRED');
  if (!String(password ?? '')) throw new AuthError('PASSWORD_REQUIRED');

  const account = ACCOUNTS[role];
  if (account.disabled) throw new AuthError('ACCOUNT_DISABLED', { role });

  if (!matches(account, String(id), password)) {
    // Kredensial sah tetapi milik akun peran lain → arahkan ke tab yang benar (tidak dihitung gagal).
    const other = ROLES.find((r) => r !== role && matches(ACCOUNTS[r], String(id), password));
    if (other) throw new AuthError('WRONG_ACCOUNT', { role, other });

    failures += 1;
    const left = MAX_ATTEMPTS - failures;
    if (left <= 0) {
      failures = 0;
      lockedUntil = now + LOCK_MS;
      throw new AuthError('LOCKED', { seconds: Math.ceil(LOCK_MS / 1000) });
    }
    throw new AuthError('INVALID_CREDENTIALS', { role, left });
  }

  failures = 0;
  lockedUntil = 0;
  current = { email: account.email, role, signedInAt: new Date().toISOString() };
  persist(current);
  current = { ...current, foundryRole: null, verified: false };
  for (const fn of loginHooks) {
    try {
      fn({ email: account.email, password, role });
    } catch {
      /* hook tidak boleh menggagalkan login */
    }
  }
  emit();
  return current;
}

function persist(session) {
  try {
    store()?.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* penyimpanan penuh/diblokir: sesi tetap aktif di memori untuk tab ini */
  }
}

/** Login akun Supabase Auth. Peran ditentukan roleService dari `user_roles` setelah sesi dibuat. */
export async function loginSupabase({ id, password }) {
  const email = String(id ?? '').trim();
  if (!email) throw new AuthError('ID_REQUIRED');
  if (!String(password ?? '')) throw new AuthError('PASSWORD_REQUIRED');
  if (!isSupabaseConfigured()) throw new AuthError('NOT_CONFIGURED');
  const client = await getSupabase();
  if (!client) throw new AuthError('NETWORK');
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data?.user) throw new AuthError(error && (!error.status || error.status >= 500) ? 'NETWORK' : 'INVALID_CREDENTIALS');
  const session = { source: 'SUPABASE', email: data.user.email ?? email, userId: data.user.id, signedInAt: new Date().toISOString() };
  persist(session);
  current = { ...session, role: 'font_designer', foundryRole: null, verified: false };
  emit();
  return current;
}

/** Terapkan peran hasil server ke sesi yang sama (memori saja; dipanggil roleService). */
export function applyServerRole(session, { role, foundryRole, userId = null }) {
  if (current !== session) return;
  current = { ...session, role, foundryRole, userId, verified: true };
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
