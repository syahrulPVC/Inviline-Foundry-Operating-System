/**
 * Generator Copy AI (Fase 3) — sisi browser.
 *
 * 1. Menyusun konteks font lengkap (X-Ray tech_facts, style family, mood tags, lisensi/Inviline.co).
 * 2. Memanggil endpoint server `POST /api/generate-copy` (Claude via ANTHROPIC_API_KEY di server).
 *    Browser tidak pernah memegang kunci Anthropic.
 * 3. Bila endpoint tak terjangkau / menolak → fallback generator terstruktur lokal.
 * 4. Menyimpan hasil ke `marketing_kits.copy_drafts` lewat storageService, sehingga ikut
 *    auto-save + Supabase Realtime (tabel foundry_marketing_kits, kolom copy_drafts jsonb)
 *    untuk akun Admin maupun Tim.
 */
import storage, { newId } from './storageService.js';
import { getSession } from './authService.js';
import { getSupabase } from '../lib/supabase.js';
import { buildCopyContext, buildDraftEntry, generateFallbackCopy, MAX_DRAFTS } from './copyGenerator.js';

export const COPY_ENDPOINT = '/api/generate-copy';

async function supabaseAccessToken() {
  try {
    const c = await getSupabase();
    if (!c) return null;
    const { data } = await c.auth.getSession();
    return data?.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * Minta draf copy ke server; selalu resolve (tidak pernah throw untuk kegagalan jaringan/API).
 * @returns {Promise<{ source: 'claude'|'fallback', model: string|null, reason: string|null, copy: object }>}
 */
export async function requestCopy(font, kit, { signal } = {}) {
  const context = buildCopyContext(font, kit);
  const local = (reason) => ({ source: 'fallback', model: null, reason, copy: generateFallbackCopy(context) });

  const headers = { 'Content-Type': 'application/json' };
  const token = await supabaseAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(COPY_ENDPOINT, { method: 'POST', headers, body: JSON.stringify({ context }), signal });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    return local('ENDPOINT_UNREACHABLE');
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* mis. host statis tanpa function → index.html / 404 */
  }
  if (!res.ok || !json?.copy) return local(json?.error ?? (res.status === 404 ? 'ENDPOINT_MISSING' : `HTTP_${res.status}`));
  return { source: json.source === 'claude' ? 'claude' : 'fallback', model: json.model ?? null, reason: json.reason ?? null, copy: json.copy };
}

/** Simpan draf baru (terbaru di depan, maks MAX_DRAFTS) ke marketing_kits.copy_drafts. */
export function saveCopyDraft(font, kit, result) {
  const session = getSession();
  const entry = buildDraftEntry({
    id: newId('copy'),
    copy: result.copy,
    source: result.source,
    model: result.model,
    reason: result.reason,
    by: session?.email ?? null,
    role: session?.role ?? null,
  });
  const current = storage.list('marketing_kits', (k) => k.id === kit?.id || k.font_id === font.id)[0] ?? null;
  const prev = Array.isArray(current?.copy_drafts) ? current.copy_drafts : [];
  const copy_drafts = [entry, ...prev].slice(0, MAX_DRAFTS);
  if (current) storage.update('marketing_kits', current.id, { copy_drafts });
  else storage.create('marketing_kits', { font_id: font.id, release_id: null, tech_facts: null, copy_drafts, status: 'DRAFT' });
  return entry;
}
