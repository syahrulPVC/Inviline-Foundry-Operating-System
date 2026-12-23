/**
 * Role Service — peran foundry sesi aktif dari `public.user_roles` (Supabase).
 *
 * - Peran sepenuhnya dari tabel. Tidak ada baris → `font_designer`.
 * - Tabel tidak bisa dibaca (jaringan/izin) → dicoba ulang, lalu fallback `font_designer` dengan
 *   `roleError` (Shell menampilkan pemberitahuan); dicek lagi saat online atau lewat retryRole().
 * - Sesi Supabase Auth sudah tidak ada / milik akun lain → logout.
 *
 * Penegakan sesungguhnya tetap di RLS (`current_foundry_role()`, `is_foundry_lead_or_admin()`,
 * dan `foundry_role()` dari app_metadata untuk tabel workspace).
 */
import { applyServerRole, getSession, logout, subscribe } from './authService.js';
import { appRoleOf, FOUNDRY_ROLES } from './accessPolicy.js';
import { getSupabase, isSupabaseConfigured } from '../lib/supabase.js';

const RETRY_MS = [500, 1500];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @returns {Promise<{ signedOut: true } | { role: string }>} melempar bila tidak bisa dipastikan */
async function fetchRole(session) {
  const client = await getSupabase();
  if (!client) throw new Error('NETWORK');
  const { data: auth, error: authError } = await client.auth.getSession();
  // Refresh token gagal karena jaringan ≠ sesi berakhir.
  if (authError && (!authError.status || authError.status >= 500)) throw authError;
  if (auth?.session?.user?.id !== session.userId) return { signedOut: true };
  const { data, error } = await client.from('user_roles').select('role').eq('user_id', session.userId).maybeSingle();
  if (error) throw error;
  return { role: FOUNDRY_ROLES.includes(data?.role) ? data.role : 'font_designer' };
}

let running = null;
async function resolve(session) {
  if (running === session) return;
  running = session;
  try {
    for (let attempt = 0; getSession() === session; attempt += 1) {
      try {
        const found = await fetchRole(session);
        if (getSession() !== session) return;
        if (found.signedOut) logout();
        else applyServerRole(session, { role: appRoleOf(found.role), foundryRole: found.role });
        return;
      } catch {
        if (attempt >= RETRY_MS.length) {
          applyServerRole(session, { role: 'font_designer', foundryRole: 'font_designer', roleError: true });
          return;
        }
        await sleep(RETRY_MS[attempt]);
      }
    }
  } finally {
    if (running === session) running = null;
  }
}

/** Baca ulang peran bila sebelumnya gagal. */
export function retryRole() {
  const session = getSession();
  return session?.roleError ? resolve(session) : Promise.resolve();
}

let started = false;
export function startRoleResolver() {
  if (started || !isSupabaseConfigured()) return;
  started = true;
  const check = (s) => {
    if (s && !s.verified) resolve(s);
  };
  subscribe(check);
  check(getSession());
  window.addEventListener('online', retryRole);
}
