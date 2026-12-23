/**
 * Role Service — peran foundry sesi aktif dari `public.user_roles` (Supabase).
 *
 * - Sesi Supabase Auth: peran sepenuhnya dari tabel; baris tidak ada / gagal dibaca → `font_designer`.
 * - Akun env Admin/Tim: bila login Supabase-nya aktif, peran tabel dipakai (hanya bisa menurunkan
 *   peran aplikasi) dan membuka antrean review untuk Lead/Admin. Tanpa sesi Supabase atau bila
 *   query gagal, peran env tetap berlaku tetapi TANPA hak review.
 *
 * Penegakan sesungguhnya tetap di RLS (`current_foundry_role()`, `is_foundry_lead_or_admin()`).
 */
import { applyServerRole, getSession, logout, subscribe } from './authService.js';
import { appRoleOf, FOUNDRY_ROLES, lowerRole } from './accessPolicy.js';
import { getSupabase, isSupabaseConfigured } from '../lib/supabase.js';
import { authReady } from '../lib/realtimeSync.js';

/** Peran dari tabel; `undefined` bila query gagal. */
async function fetchFoundryRole(client, userId) {
  try {
    const { data, error } = await client.from('user_roles').select('role').eq('user_id', userId).maybeSingle();
    if (error) return undefined;
    return FOUNDRY_ROLES.includes(data?.role) ? data.role : 'font_designer';
  } catch {
    return undefined;
  }
}

async function resolve(session) {
  const viaSupabase = session.source === 'SUPABASE';
  await authReady();
  const client = await getSupabase();
  let user = null;
  try {
    user = (await client?.auth.getSession())?.data?.session?.user ?? null;
  } catch {
    /* dianggap tanpa sesi */
  }
  if (getSession() !== session) return;
  if (viaSupabase && user?.id !== session.userId) {
    logout();
    return;
  }
  if (!user || user.email?.toLowerCase() !== session.email.toLowerCase()) {
    applyServerRole(session, { role: session.role, foundryRole: null });
    return;
  }
  const found = await fetchFoundryRole(client, user.id);
  if (viaSupabase) applyServerRole(session, { role: appRoleOf(found), foundryRole: found ?? 'font_designer', userId: user.id });
  else applyServerRole(session, { role: found ? lowerRole(session.role, appRoleOf(found)) : session.role, foundryRole: found ?? null, userId: user.id });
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
}
