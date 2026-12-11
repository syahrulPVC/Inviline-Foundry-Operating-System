/**
 * Auth Service — gerbang login admin Inviline Foundry OS (Fase 1, sisi klien).
 *
 * - Kredensial dibaca dari `VITE_ADMIN_EMAIL` & `VITE_ADMIN_PASSWORD` (file `.env.local`
 *   atau Environment Variables di Vercel). Bila tidak diisi, dipakai kredensial demo lokal
 *   (FALLBACK_CREDENTIALS) yang ditampilkan terbuka di panel bantuan login & README —
 *   itu bukan rahasia, hanya agar aplikasi bisa langsung dicoba.
 * - Sesi disimpan di key terpisah `inviline.auth.session` (localStorage), BUKAN lewat
 *   storageService: tidak ikut backup JSON dan tidak terhapus oleh "Reset data".
 *   Sesi bertahan saat reload sampai pengguna menekan Logout.
 *
 * Catatan keamanan: variabel `VITE_*` ikut ter-bundle ke JavaScript klien, jadi gerbang
 * ini adalah pemisah akses ringan untuk tim, bukan pengganti autentikasi server.
 * Saat migrasi ke backend, ganti `login()` dengan panggilan API — kontrak fungsinya sama.
 */

export const SESSION_KEY = 'inviline.auth.session';
export const ROLES = ['ADMIN', 'PRODUCTION'];
/** Kode error login → kunci i18n `auth.err_<CODE>`. */
export const AUTH_ERRORS = ['ID_REQUIRED', 'PASSWORD_REQUIRED', 'ROLE_REQUIRED', 'INVALID_CREDENTIALS', 'LOCKED'];

/** Kredensial demo lokal — aman dipublikasikan, dipakai hanya bila env tidak diisi. */
export const FALLBACK_CREDENTIALS = Object.freeze({ email: 'admin@inviline.local', password: 'inviline-foundry' });

const MAX_ATTEMPTS = 5;
const LOCK_MS = 30_000;

const env = import.meta.env ?? {};
const envEmail = String(env.VITE_ADMIN_EMAIL ?? '').trim();
const envPassword = String(env.VITE_ADMIN_PASSWORD ?? '');
const usingEnv = Boolean(envEmail && envPassword);
const CREDENTIALS = usingEnv ? { email: envEmail, password: envPassword } : FALLBACK_CREDENTIALS;

/** Info lingkungan untuk panel status di layar cover (tanpa membocorkan kredensial env). */
export function getAuthEnvironment() {
  return {
    source: usingEnv ? 'ENV' : 'FALLBACK',
    mode: env.PROD ? 'PRODUCTION' : 'DEVELOPMENT',
    fallback: usingEnv ? null : FALLBACK_CREDENTIALS,
  };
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
  return Boolean(s && typeof s === 'object' && typeof s.email === 'string' && s.email && ROLES.includes(s.role) && typeof s.signedInAt === 'string');
}

function readSession() {
  try {
    const raw = store()?.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return isValidSession(s) ? s : null;
  } catch {
    return null;
  }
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
let failures = 0;
let lockedUntil = 0;

/** Email lengkap atau username (bagian sebelum "@") — tidak peka huruf besar/kecil. */
function matchesId(input) {
  const id = input.trim().toLowerCase();
  const email = CREDENTIALS.email.toLowerCase();
  return id === email || (email.includes('@') && id === email.split('@')[0]);
}

/**
 * Validasi + cocokkan kredensial. Melempar AuthError (code ∈ AUTH_ERRORS) atau
 * mengembalikan sesi baru yang sudah disimpan.
 */
export function login({ id, password, role }) {
  const now = Date.now();
  if (lockedUntil > now) throw new AuthError('LOCKED', { seconds: Math.ceil((lockedUntil - now) / 1000) });
  if (!String(id ?? '').trim()) throw new AuthError('ID_REQUIRED');
  if (!String(password ?? '')) throw new AuthError('PASSWORD_REQUIRED');
  if (!ROLES.includes(role)) throw new AuthError('ROLE_REQUIRED');

  if (!matchesId(String(id)) || password !== CREDENTIALS.password) {
    failures += 1;
    const left = MAX_ATTEMPTS - failures;
    if (left <= 0) {
      failures = 0;
      lockedUntil = now + LOCK_MS;
      throw new AuthError('LOCKED', { seconds: Math.ceil(LOCK_MS / 1000) });
    }
    throw new AuthError('INVALID_CREDENTIALS', { left });
  }

  failures = 0;
  lockedUntil = 0;
  current = { email: CREDENTIALS.email, role, signedInAt: new Date().toISOString() };
  try {
    store()?.setItem(SESSION_KEY, JSON.stringify(current));
  } catch {
    /* penyimpanan penuh/diblokir: sesi tetap aktif di memori untuk tab ini */
  }
  emit();
  return current;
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

const authService = { getSession, subscribe, login, logout, getAuthEnvironment };
export default authService;
