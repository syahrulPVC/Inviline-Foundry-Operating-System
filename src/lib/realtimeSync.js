/**
 * realtimeSync — Real-Time Database Inviline Foundry OS (Supabase PostgreSQL + Realtime).
 *
 * Alur:
 *  1. Boot      : (opsional) tautkan sesi Supabase Auth → `foundry_whoami()` (peran efektif server)
 *                 → langganan Postgres Changes semua tabel → hidrasi (ambil semua baris).
 *  2. Rekonsiliasi: cache lokal (storageService) disamakan dengan database. Record lokal yang belum
 *                 pernah tersinkron (data localStorage lama) atau diubah saat offline dikirim
 *                 (last-writer-wins per updated_at); record yang dihapus di perangkat lain dibuang.
 *                 Migrasi satu kali: admin juga menggabungkan snapshot lama `workspace/state.json`.
 *  3. Auto-save : setiap perubahan lokal (hook storageService) dicatat di jurnal persisten lalu
 *                 dikirim ke Postgres dengan debounce (700 ms, maks 4 dtk) — hanya baris yang
 *                 benar-benar berubah (diff terhadap cache baris server).
 *  4. Realtime  : INSERT/UPDATE/DELETE dari perangkat lain diterapkan langsung ke cache lokal
 *                 (UI ikut ter-render). Echo dari tab ini diabaikan (client_id).
 *  5. Penjaga ketik: record yang sedang diedit (perubahan lokal < 2,5 dtk, atau ada field teks
 *                 aktif dan record diedit < 20 dtk) tidak ditimpa — update remote ditunda, lalu
 *                 digabung 3 arah per field (field yang diubah lokal menang) saat record "dingin".
 *
 * Tanpa Supabase (env kosong/tidak valid) modul ini diam: status `OFF`, data tetap di fallback lokal.
 */
import storage, { setChangeHook } from '../services/storageService.js';
import { ENTITY_NAMES } from '../data/schema.js';
import { getSession, subscribe as subscribeSession, onCredentialLogin } from '../services/authService.js';
import { getSupabase, isSupabaseConfigured, supabaseHost } from './supabase.js';
import { readLegacySnapshot } from './foundryStorage.js';
import { DB_TABLES, SHARED_PREF_KEYS, MIGRATION_KEY, canDb } from './realtimeDefs.js';
import {
  TABLE_SPECS,
  CHILD_TABLES,
  ENTITY_TABLE,
  canonRow,
  rowKey,
  decomposeRecord,
  composeRecord,
  sameRow,
  same,
  mergeRecord,
  normTs,
} from './realtimeSchema.js';

// ---------------------------------------------------------------------------
// Konstanta
// ---------------------------------------------------------------------------
const DEBOUNCE_MS = 700;
const MAX_WAIT_MS = 4000;
const HOT_MS = 2500;
const HOT_TYPING_MS = 20000;
const APPLY_DELAY_MS = 40;
const PAGE = 1000;
const CHUNK = 400;
const RETRY_MIN_MS = 3000;
const RETRY_MAX_MS = 60000;
const JOURNAL_KEY = 'inviline.v1.__rt_journal';
const PREFS = '__prefs';
const SETTINGS = DB_TABLES.settings;

/** Id unik tab ini — dipakai meredam echo realtime dari tulisan sendiri. */
export const CLIENT_ID = `c_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

const now = () => Date.now();
const iso = () => new Date().toISOString();
const hasWindow = typeof window !== 'undefined';

// ---------------------------------------------------------------------------
// Status (useSyncExternalStore)
// ---------------------------------------------------------------------------
const statusListeners = new Set();
let status = {
  configured: isSupabaseConfigured(),
  state: isSupabaseConfigured() ? 'CONNECTING' : 'OFF',
  host: supabaseHost(),
  role: null, // peran efektif yang dipakai mesin (min(peran aplikasi, peran server))
  serverRole: null, // hasil foundry_whoami
  roleSource: null, // JWT | ANON | NONE
  roleMismatch: false, // peran server < peran aplikasi (mis. admin tanpa Supabase Auth)
  issue: null, // masalah konfigurasi permanen (SCHEMA_MISSING, NO_ACCESS, AUTH_NO_ROLE)
  lastError: null,
  lastErrorAt: null,
  pending: 0,
  lastWriteAt: null,
  lastEventAt: null,
  hydratedAt: null,
  migration: 'UNKNOWN',
  migrationAt: null,
};

function setStatus(patch) {
  let changed = false;
  for (const k of Object.keys(patch)) if (status[k] !== patch[k]) changed = true;
  if (!changed) return;
  status = { ...status, ...patch };
  statusListeners.forEach((fn) => fn());
}

export const getRealtimeStatus = () => status;
export const subscribeRealtimeStatus = (fn) => (statusListeners.add(fn), () => statusListeners.delete(fn));

function reportError(code) {
  setStatus({ lastError: code, lastErrorAt: iso() });
}

// ---------------------------------------------------------------------------
// Jurnal persisten (bertahan saat reload/offline)
// ---------------------------------------------------------------------------
function ls() {
  try {
    return hasWindow ? window.localStorage : null;
  } catch {
    return null;
  }
}

const journal = {
  connected: false, // perangkat ini pernah terhidrasi dari database (host yang sama)
  synced: new Map(), // entity → Set<id> yang diketahui ada di server
  dirty: new Map(), // entity|__prefs → Set<id|key> yang belum terkirim
  lastWriteAt: null,
};

function loadJournal() {
  try {
    const j = JSON.parse(ls()?.getItem(JOURNAL_KEY) ?? 'null');
    if (!j || j.v !== 1 || j.host !== status.host) return;
    journal.connected = Boolean(j.connected);
    for (const [e, ids] of Object.entries(j.synced ?? {})) journal.synced.set(e, new Set(ids));
    for (const [e, ids] of Object.entries(j.dirty ?? {})) journal.dirty.set(e, new Set(ids));
    journal.lastWriteAt = j.lastWriteAt ?? null;
  } catch {
    /* jurnal rusak → anggap perangkat baru (rekonsiliasi LWW) */
  }
}

let journalTimer = null;
function persistJournal() {
  clearTimeout(journalTimer);
  journalTimer = setTimeout(() => {
    const obj = (m) => Object.fromEntries([...m].map(([k, v]) => [k, [...v]]));
    try {
      ls()?.setItem(
        JOURNAL_KEY,
        JSON.stringify({ v: 1, host: status.host, connected: journal.connected, synced: obj(journal.synced), dirty: obj(journal.dirty), lastWriteAt: journal.lastWriteAt }),
      );
    } catch {
      /* kuota penuh — jurnal tetap di memori */
    }
  }, 400);
}

const setOf = (m, e) => (m.has(e) ? m.get(e) : (m.set(e, new Set()), m.get(e)));
const dirtyOf = (e) => setOf(journal.dirty, e);
const syncedOf = (e) => setOf(journal.synced, e);
const pendingCount = () => [...journal.dirty.values()].reduce((a, s) => a + s.size, 0);

// ---------------------------------------------------------------------------
// Cache baris server (kanonik) + tombstone
// ---------------------------------------------------------------------------
const cache = new Map(); // table → Map<key, row>
const childIdx = new Map(); // child table → Map<fontId, Map<id, row>>
const serverStamp = new Map(); // `${table}\0${key}` → server_updated_at (ISO)
const tombs = new Map(); // `${table}\0${key}` → waktu hapus (ISO)
const settingsCache = new Map(); // key → { value, updated_at }

function resetCache() {
  cache.clear();
  childIdx.clear();
  serverStamp.clear();
  tombs.clear();
  settingsCache.clear();
}

const tableMap = (t) => (cache.has(t) ? cache.get(t) : (cache.set(t, new Map()), cache.get(t)));

/** Simpan baris ke cache. Mengembalikan false bila data lebih lama dari yang sudah diketahui. */
function cacheSet(table, row, sv = null) {
  const key = rowKey(table, row);
  const sk = `${table}\0${key}`;
  if (sv) {
    const known = serverStamp.get(sk);
    const dead = tombs.get(sk);
    if ((known && known > sv) || (dead && dead >= sv)) return false;
    serverStamp.set(sk, sv);
    tombs.delete(sk);
  }
  tableMap(table).set(key, row);
  if (TABLE_SPECS[table]?.child) {
    const byFont = childIdx.has(table) ? childIdx.get(table) : (childIdx.set(table, new Map()), childIdx.get(table));
    const kids = byFont.has(row.font_id) ? byFont.get(row.font_id) : (byFont.set(row.font_id, new Map()), byFont.get(row.font_id));
    kids.set(row.id, row);
  }
  return true;
}

function cacheDel(table, pk, at = null) {
  const key = rowKey(table, pk);
  const sk = `${table}\0${key}`;
  const row = cache.get(table)?.get(key);
  cache.get(table)?.delete(key);
  serverStamp.delete(sk);
  if (at) tombs.set(sk, at);
  if (TABLE_SPECS[table]?.child) childIdx.get(table)?.get(String(pk.font_id ?? row?.font_id))?.delete(String(pk.id));
  return row ?? null;
}

/** Hapus seluruh anak sebuah font dari cache (cascade di server). */
function dropChildren(fontId, at) {
  for (const t of CHILD_TABLES) {
    const kids = childIdx.get(t)?.get(String(fontId));
    if (!kids) continue;
    for (const id of [...kids.keys()]) cacheDel(t, { font_id: fontId, id }, at);
  }
}

const ledgerOn = () => canDb(status.role, DB_TABLES.licenses, 'select');

function childrenOf(fontId) {
  const pick = (t) => [...(childIdx.get(t)?.get(String(fontId))?.values() ?? [])];
  return { styles: pick(DB_TABLES.styles), channels: pick(DB_TABLES.channels), licenses: pick(DB_TABLES.licenses), royalties: pick(DB_TABLES.royalties) };
}

function composeFromCache(entity, id) {
  const row = cache.get(ENTITY_TABLE[entity])?.get(String(id));
  if (!row) return null;
  return composeRecord(entity, row, entity === 'fonts' ? childrenOf(id) : undefined, { ledger: ledgerOn() });
}

// ---------------------------------------------------------------------------
// Klasifikasi error Supabase/PostgREST → kode REALTIME_ERRORS
// ---------------------------------------------------------------------------
function dbError(error) {
  const msg = String(error?.message ?? error?.details ?? error ?? '').toLowerCase();
  const code = String(error?.code ?? '');
  let c = 'UNKNOWN';
  if (/failed to fetch|networkerror|network request|load failed|fetch failed|timeout|timed out|econn|enotfound/.test(msg) || code === 'NETWORK') c = 'NETWORK';
  else if (code === '42501' || /row-level security|permission denied|violates row-level/.test(msg)) c = 'POLICY';
  else if (['PGRST202', 'PGRST205', '42P01', '42883', 'PGRST204'].includes(code) || /does not exist|could not find the (table|function)|schema cache/.test(msg)) c = 'SCHEMA_MISSING';
  else if (/^(22|23)/.test(code)) c = 'INVALID_DATA';
  return Object.assign(new Error(c), { code: c, cause: error });
}

// ---------------------------------------------------------------------------
// Penjaga ketik (record yang sedang diedit tidak ditimpa realtime)
// ---------------------------------------------------------------------------
const lastEdit = new Map(); // `${entity}\0${id}` → ms
const deferred = new Set();

function editingField() {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement;
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'image'].includes(String(el.type).toLowerCase());
}

function isHot(key) {
  const t = lastEdit.get(key);
  if (!t) return false;
  const age = now() - t;
  return age < HOT_MS || (age < HOT_TYPING_MS && editingField());
}

// ---------------------------------------------------------------------------
// State mesin
// ---------------------------------------------------------------------------
let client = null;
let channel = null;
let gen = 0;
let hydrated = false;
let buffer = [];
let dropped = false;
let flushing = false;
let flushAgain = false;
let flushTimer = null;
let firstDirtyAt = null;
let retryMs = RETRY_MIN_MS;
let retryTimer = null;
let applyTimer = null;
let deferTimer = null;
const pendingApply = new Set();
const bases = new Map(); // `${entity}\0${id}` → keadaan server saat perubahan lokal dimulai
let authLink = Promise.resolve();
let hookInstalled = false;
let migrationPending = null; // info migrasi untuk ditulis setelah flush pertama

const k2 = (entity, id) => `${entity}\0${id}`;
const split = (key) => {
  const i = key.indexOf('\0');
  return [key.slice(0, i), key.slice(i + 1)];
};

// ---------------------------------------------------------------------------
// Jurnal perubahan lokal (hook storageService)
// ---------------------------------------------------------------------------
function markDirty(entity, id) {
  const set = dirtyOf(entity);
  const key = k2(entity, id);
  if (!set.has(id)) {
    set.add(id);
    if (hydrated && entity !== PREFS && !bases.has(key)) bases.set(key, composeFromCache(entity, id));
  }
  lastEdit.set(key, now());
}

function onLocalChange(entity, changed, removed) {
  if (entity === PREFS) {
    const keys = changed.filter((k) => SHARED_PREF_KEYS.includes(k));
    if (!keys.length) return;
    keys.forEach((k) => markDirty(PREFS, k));
  } else {
    for (const id of changed) markDirty(entity, id);
    for (const id of removed) markDirty(entity, id);
  }
  setStatus({ pending: pendingCount() });
  persistJournal();
  scheduleFlush();
}

function installHook() {
  if (hookInstalled) return;
  hookInstalled = true;
  loadJournal();
  setStatus({ pending: pendingCount(), lastWriteAt: journal.lastWriteAt });
  setChangeHook(onLocalChange);
}

function scheduleFlush(delay = DEBOUNCE_MS) {
  if (!hydrated) return;
  if (firstDirtyAt == null) firstDirtyAt = now();
  const waited = now() - firstDirtyAt;
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => flush(), waited >= MAX_WAIT_MS ? 0 : delay);
}

// ---------------------------------------------------------------------------
// Ambil data
// ---------------------------------------------------------------------------
const pkCols = (table) => (table === SETTINGS ? ['key'] : TABLE_SPECS[table]?.child ? ['font_id', 'id'] : ['id']);

async function fetchAll(table) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    let q = client.from(table).select('*');
    for (const c of pkCols(table)) q = q.order(c, { ascending: true });
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw dbError(error);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

function readableTables() {
  return [DB_TABLES.fonts, DB_TABLES.styles, DB_TABLES.channels, DB_TABLES.licenses, DB_TABLES.royalties, DB_TABLES.releases, DB_TABLES.kits, DB_TABLES.metrics, DB_TABLES.notes, DB_TABLES.jobs, SETTINGS].filter(
    (t) => canDb(status.role, t, 'select'),
  );
}

function ingest(table, raw) {
  if (table === SETTINGS) {
    settingsCache.set(raw.key, { value: raw.value, updated_at: normTs(raw.updated_at) });
    return true;
  }
  return cacheSet(table, canonRow(table, raw), normTs(raw.server_updated_at));
}

// ---------------------------------------------------------------------------
// Hidrasi + rekonsiliasi
// ---------------------------------------------------------------------------
const newer = (a, b) => String(a?.updated_at ?? '') > String(b?.updated_at ?? '');
const isEmptyValue = (v) => v == null || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);

async function hydrate(my) {
  hydrated = false;
  setStatus({ state: 'SYNCING' });
  const tables = readableTables();
  const results = await Promise.all(tables.map((t) => fetchAll(t)));
  if (my !== gen) return;
  resetCache();
  tables.forEach((t, i) => results[i].forEach((r) => ingest(t, r)));

  // Migrasi satu kali dari snapshot Storage lama (workspace/state.json) — khusus admin.
  const marker = settingsCache.get(MIGRATION_KEY)?.value ?? null;
  migrationPending = null;
  if (marker) setStatus({ migration: 'DONE', migrationAt: marker.at ?? null });
  else if (canDb(status.role, SETTINGS, 'insert', MIGRATION_KEY)) {
    setStatus({ migration: 'RUNNING' });
    const snapshot = await readLegacySnapshot();
    if (my !== gen) return;
    let fromSnapshot = 0;
    if (snapshot) {
      try {
        const summary = storage.importBackup(snapshot, { mode: 'newer' });
        fromSnapshot = Object.values(summary).reduce((a, n) => a + n, 0);
      } catch {
        /* snapshot rusak/lebih baru — abaikan, data lokal tetap dimigrasi */
      }
    }
    migrationPending = { snapshot: fromSnapshot };
  } else setStatus({ migration: 'PENDING_ADMIN' });

  const pushed = reconcile();
  if (migrationPending) migrationPending.local = pushed;

  journal.connected = true;
  persistJournal();
  hydrated = true;
  retryMs = RETRY_MIN_MS;
  setStatus({ state: dropped ? 'OFFLINE' : 'LIVE', hydratedAt: iso(), pending: pendingCount() });

  const queued = buffer;
  buffer = [];
  queued.forEach(onEvent);
  await flush();
  if (my === gen && migrationPending) await writeMigrationMarker();
}

/** Samakan cache lokal dengan database. Mengembalikan jumlah record lokal yang dikirim. */
function reconcile() {
  const first = !journal.connected;
  let pushedTotal = 0;
  bases.clear();
  for (const entity of ENTITY_NAMES) {
    const table = ENTITY_TABLE[entity];
    const remote = new Map();
    for (const id of cache.get(table)?.keys() ?? []) remote.set(id, composeFromCache(entity, id));
    const dirty = dirtyOf(entity);
    const synced = syncedOf(entity);
    const push = new Set();
    const result = [];
    const seen = new Set();

    for (const l of storage.list(entity)) {
      if (l?.id == null) continue;
      const id = String(l.id);
      seen.add(id);
      const rec = remote.get(id);
      if (rec) {
        if ((first || dirty.has(id)) && newer(l, rec)) {
          result.push(l);
          push.add(id);
        } else result.push(rec);
      } else if (!first && synced.has(id) && !dirty.has(id)) {
        // Dihapus di perangkat lain saat tab ini tidak tersambung.
      } else {
        result.push(l);
        push.add(id);
      }
    }
    // Record yang hanya ada di server (urut waktu dibuat), kecuali yang dihapus lokal saat offline.
    const remoteOnly = [...remote.values()].filter((r) => !seen.has(String(r.id)));
    remoteOnly.sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')) || String(a.id).localeCompare(String(b.id)));
    for (const r of remoteOnly) {
      if (!first && dirty.has(String(r.id))) push.add(String(r.id)); // dihapus lokal saat offline → kirim hapus
      else result.push(r);
    }

    storage.applyRemoteAll(entity, result);
    journal.dirty.set(entity, push);
    journal.synced.set(entity, new Set(remote.keys()));
    for (const id of push) bases.set(k2(entity, id), remote.get(id) ?? null);
    pushedTotal += push.size;
  }

  // Preferensi bersama (Trend Radar, tinjauan kanibalisasi).
  const prefDirty = dirtyOf(PREFS);
  const nextPrefDirty = new Set();
  for (const key of SHARED_PREF_KEYS) {
    const remote = settingsCache.get(key);
    const local = storage.getPref(key, undefined);
    if (remote) {
      const keepLocal = local !== undefined && !same(local, remote.value) && (first ? isEmptyValue(remote.value) && !isEmptyValue(local) : prefDirty.has(key));
      if (keepLocal) nextPrefDirty.add(key);
      else if (!same(local, remote.value)) storage.applyRemotePref(key, remote.value);
    } else if (local !== undefined && !isEmptyValue(local)) nextPrefDirty.add(key);
  }
  journal.dirty.set(PREFS, nextPrefDirty);
  return pushedTotal + nextPrefDirty.size;
}

// ---------------------------------------------------------------------------
// Kirim perubahan (auto-save)
// ---------------------------------------------------------------------------
function collectWork() {
  const work = [];
  for (const [entity, ids] of journal.dirty) {
    for (const id of ids) {
      if (entity === PREFS) work.push({ entity, id, ref: storage.getPref(id, undefined) });
      else work.push({ entity, id, ref: storage.get(entity, id) });
    }
  }
  return work;
}

function buildPlan(work) {
  const role = status.role;
  const ledger = ledgerOn();
  const upserts = new Map(); // table → [{ row, owner }]
  const deletes = []; // { table, fontId?, ids, owners: Map<id, owner> }
  const entityDeletes = new Map(); // table → Map<id, owner> (digabung jadi satu request per tabel)
  const done = []; // item tanpa perubahan nyata
  const blocked = []; // item yang pasti ditolak RLS untuk peran ini
  const addUp = (table, row, owner) => (upserts.has(table) ? upserts.get(table) : (upserts.set(table, []), upserts.get(table))).push({ row, owner });

  for (const w of work) {
    if (w.entity === PREFS) {
      if (w.ref === undefined) {
        done.push(w);
        continue;
      }
      if (!canDb(role, SETTINGS, 'update', w.id)) {
        blocked.push(w);
        continue;
      }
      const cur = settingsCache.get(w.id);
      if (cur && same(cur.value, w.ref)) done.push(w);
      else addUp(SETTINGS, { key: w.id, value: w.ref ?? null, updated_at: iso() }, w);
      continue;
    }
    const table = ENTITY_TABLE[w.entity];
    if (!w.ref) {
      if (!cache.get(table)?.has(String(w.id))) done.push(w);
      else if (!canDb(role, table, 'delete')) blocked.push(w);
      else {
        if (!entityDeletes.has(table)) entityDeletes.set(table, new Map());
        entityDeletes.get(table).set(String(w.id), w);
      }
      continue;
    }
    if (!canDb(role, table, 'update')) {
      blocked.push(w);
      continue;
    }
    const parts = decomposeRecord(w.entity, w.ref, { ledger });
    let changed = false;
    for (const [t, rows] of Object.entries(parts)) {
      for (const row of rows) {
        const cached = cache.get(t)?.get(rowKey(t, row));
        if (!cached || !sameRow(row, cached)) {
          addUp(t, row, w);
          changed = true;
        }
      }
      if (TABLE_SPECS[t]?.child) {
        const keep = new Set(rows.map((r) => r.id));
        const gone = [...(childIdx.get(t)?.get(String(w.id))?.keys() ?? [])].filter((id) => !keep.has(id));
        if (gone.length) {
          deletes.push({ table: t, fontId: String(w.id), ids: gone, owners: new Map(gone.map((id) => [id, w])) });
          changed = true;
        }
      }
    }
    if (!changed) done.push(w);
  }
  for (const [table, owners] of entityDeletes) {
    const ids = [...owners.keys()];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const part = ids.slice(i, i + CHUNK);
      deletes.push({ table, ids: part, owners: new Map(part.map((id) => [id, owners.get(id)])) });
    }
  }
  return { upserts, deletes, done, blocked };
}

const UPSERT_ORDER = [DB_TABLES.fonts, DB_TABLES.styles, DB_TABLES.channels, DB_TABLES.licenses, DB_TABLES.royalties, DB_TABLES.releases, DB_TABLES.kits, DB_TABLES.metrics, DB_TABLES.notes, DB_TABLES.jobs, SETTINGS];

const withMeta = (row) => ({ ...row, client_id: CLIENT_ID, updated_by: getSession()?.email ?? null });

async function upsertRows(table, items, rejected) {
  const onConflict = pkCols(table).join(',');
  const returning = [...pkCols(table), 'server_updated_at'].join(',');
  const send = async (list) => {
    const { data, error } = await client.from(table).upsert(list.map((x) => withMeta(x.row)), { onConflict }).select(returning);
    if (error) return dbError(error);
    const stamps = new Map((data ?? []).map((d) => [table === SETTINGS ? d.key : rowKey(table, d), normTs(d.server_updated_at)]));
    for (const { row } of list) {
      if (table === SETTINGS) settingsCache.set(row.key, { value: row.value, updated_at: row.updated_at });
      else cacheSet(table, row, stamps.get(rowKey(table, row)) ?? null);
    }
    return null;
  };
  for (let i = 0; i < items.length; i += CHUNK) {
    const chunk = items.slice(i, i + CHUNK);
    const err = await send(chunk);
    if (!err) continue;
    if (err.code === 'NETWORK') throw err;
    // Pisahkan baris yang ditolak (RLS / data tidak valid) dari yang sah.
    for (const item of chunk) {
      const e2 = await send([item]);
      if (!e2) continue;
      if (e2.code === 'NETWORK') throw e2;
      rejected.set(k2(item.owner.entity, item.owner.id), e2.code);
    }
  }
}

async function deleteRows({ table, fontId, ids, owners }, rejected) {
  let q = client.from(table).delete();
  if (fontId) q = q.eq('font_id', fontId);
  const { data, error } = await q.in('id', ids).select(pkCols(table).join(','));
  if (error) {
    const e = dbError(error);
    if (e.code === 'NETWORK') throw e;
    for (const o of owners.values()) rejected.set(k2(o.entity, o.id), e.code);
    return;
  }
  const gone = new Set((data ?? []).map((d) => String(d.id)));
  const at = iso();
  for (const id of ids) {
    const known = cache.get(table)?.has(rowKey(table, { font_id: fontId, id }));
    if (gone.has(id)) {
      cacheDel(table, { font_id: fontId, id }, at);
      if (table === DB_TABLES.fonts) dropChildren(id, at);
    } else if (known) {
      const o = owners.get(id); // RLS menyaring baris → tidak terhapus
      rejected.set(k2(o.entity, o.id), 'POLICY');
    }
  }
}

/** Kembalikan record lokal ke keadaan server (setelah tulisan ditolak). */
function revert(entity, id) {
  bases.delete(k2(entity, id));
  dirtyOf(entity).delete(id);
  if (entity === PREFS) {
    const cur = settingsCache.get(id);
    storage.applyRemotePref(id, cur ? cur.value : undefined);
    return;
  }
  const remote = composeFromCache(entity, id);
  if (remote) storage.applyRemote(entity, [remote]);
  else storage.applyRemote(entity, [], [id]);
}

async function flush() {
  if (!hydrated || !client) return;
  if (flushing) {
    flushAgain = true;
    return;
  }
  clearTimeout(flushTimer);
  flushTimer = null;
  // Update remote yang tertunda untuk record kotor digabung dulu (field yang diedit lokal tetap
  // menang) — agar tulisan ini tidak menimpa perubahan perangkat lain dengan nilai lama.
  const stale = [...deferred].filter((key) => {
    const [entity, id] = split(key);
    return dirtyOf(entity).has(id);
  });
  if (stale.length) applyKeys(stale, true);
  const work = collectWork();
  firstDirtyAt = null;
  if (!work.length) return;
  flushing = true;
  const my = gen;
  try {
    const plan = buildPlan(work);
    const rejected = new Map();
    for (const w of plan.blocked) rejected.set(k2(w.entity, w.id), 'POLICY');
    for (const table of UPSERT_ORDER) if (plan.upserts.has(table)) await upsertRows(table, plan.upserts.get(table), rejected);
    for (const d of plan.deletes.filter((x) => x.table !== DB_TABLES.fonts)) await deleteRows(d, rejected);
    for (const d of plan.deletes.filter((x) => x.table === DB_TABLES.fonts)) await deleteRows(d, rejected);
    if (my !== gen) return;

    let wrote = false;
    for (const w of work) {
      const key = k2(w.entity, w.id);
      if (rejected.has(key)) {
        revert(w.entity, w.id);
        continue;
      }
      wrote = true;
      // Masih sama dengan yang dikirim? → bersih. Berubah lagi selama pengiriman → tetap kotor.
      const current = w.entity === PREFS ? storage.getPref(w.id, undefined) : storage.get(w.entity, w.id);
      if (current === w.ref || (w.entity === PREFS && same(current, w.ref))) {
        dirtyOf(w.entity).delete(w.id);
        bases.delete(key);
        if (w.entity !== PREFS) {
          if (w.ref) syncedOf(w.entity).add(String(w.id));
          else syncedOf(w.entity).delete(String(w.id));
        }
      } else bases.set(key, w.entity === PREFS ? null : composeFromCache(w.entity, w.id));
    }
    if (rejected.size) reportError([...rejected.values()][0]);
    if (wrote) journal.lastWriteAt = iso();
    retryMs = RETRY_MIN_MS;
    persistJournal();
    setStatus({ pending: pendingCount(), lastWriteAt: journal.lastWriteAt, ...(status.state === 'OFFLINE' && !dropped ? { state: 'LIVE' } : {}) });
  } catch (e) {
    // Jaringan putus (atau error tak terduga): perubahan tetap di jurnal, coba lagi dengan backoff.
    const code = e?.code ?? 'UNKNOWN';
    reportError(code);
    if (code === 'NETWORK') setStatus({ state: 'OFFLINE' });
    flushAgain = false;
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flush();
    }, retryMs);
    retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
  } finally {
    flushing = false;
    if (my === gen && hydrated && (flushAgain || (pendingCount() && !flushTimer))) {
      flushAgain = false;
      scheduleFlush();
    }
  }
}

async function writeMigrationMarker() {
  const info = { at: iso(), by: getSession()?.email ?? null, snapshot: migrationPending?.snapshot ?? 0, local: migrationPending?.local ?? 0, client: CLIENT_ID };
  const { error } = await client.from(SETTINGS).upsert([withMeta({ key: MIGRATION_KEY, value: info, updated_at: info.at })], { onConflict: 'key' });
  if (error) {
    reportError(dbError(error).code);
    return null;
  }
  settingsCache.set(MIGRATION_KEY, { value: info, updated_at: info.at });
  migrationPending = null;
  setStatus({ migration: 'DONE', migrationAt: info.at });
  return info;
}

// ---------------------------------------------------------------------------
// Event realtime (Postgres Changes)
// ---------------------------------------------------------------------------
function onEvent(p) {
  if (!p?.table) return;
  if (!hydrated) {
    buffer.push(p);
    return;
  }
  setStatus({ lastEventAt: iso() });
  const table = p.table;
  const at = normTs(p.commit_timestamp) ?? iso();

  if (table === SETTINGS) {
    if (p.eventType === 'DELETE') {
      const key = p.old?.key;
      if (key == null) return;
      settingsCache.delete(key);
      if (SHARED_PREF_KEYS.includes(key)) queueApply(PREFS, key);
      return;
    }
    const row = p.new ?? {};
    settingsCache.set(row.key, { value: row.value, updated_at: normTs(row.updated_at) });
    if (row.key === MIGRATION_KEY) setStatus({ migration: 'DONE', migrationAt: row.value?.at ?? null });
    if (row.client_id !== CLIENT_ID && SHARED_PREF_KEYS.includes(row.key)) queueApply(PREFS, row.key);
    return;
  }

  const spec = TABLE_SPECS[table];
  if (!spec || !canDb(status.role, table, 'select')) return;

  if (p.eventType === 'DELETE') {
    const old = p.old ?? {};
    if (old.id == null) return;
    const prev = cacheDel(table, old, at);
    if (spec.child) {
      const fontId = old.font_id ?? prev?.font_id;
      if (fontId != null) queueApply('fonts', String(fontId));
    } else {
      if (table === DB_TABLES.fonts) dropChildren(old.id, at);
      queueApply(spec.entity, String(old.id));
    }
    return;
  }

  const raw = p.new ?? {};
  if (Array.isArray(p.errors) && p.errors.length) {
    // Payload terpotong (mis. xray_report besar): ambil ulang barisnya, atau resync bila PK pun tidak ada.
    if (raw.id != null) refetchRow(table, raw);
    else scheduleResync();
    return;
  }
  if (!ingest(table, raw)) return; // lebih lama dari yang sudah diketahui
  if (raw.client_id === CLIENT_ID) return; // echo tulisan tab ini
  queueApply(spec.child ? 'fonts' : spec.entity, String(spec.child ? raw.font_id : raw.id));
}

/** Ambil ulang & rekonsiliasi semua data tanpa membongkar kanal (mis. setelah kanal tersambung kembali). */
function resync() {
  const my = gen;
  hydrate(my).catch((e) => {
    if (my !== gen) return;
    reportError(e?.code ?? 'UNKNOWN');
    setStatus({ state: 'OFFLINE' });
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      if (my === gen) restart();
    }, retryMs);
    retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
  });
}

let resyncTimer = null;
function scheduleResync() {
  clearTimeout(resyncTimer);
  resyncTimer = setTimeout(() => {
    resyncTimer = null;
    if (hydrated) resync();
  }, 5000);
}

/** Payload realtime terpotong (mis. xray_report besar) → ambil ulang barisnya. */
async function refetchRow(table, pk) {
  if (!client || pk?.id == null) return;
  let q = client.from(table).select('*').eq('id', pk.id);
  if (TABLE_SPECS[table]?.child) q = q.eq('font_id', pk.font_id);
  const { data, error } = await q;
  if (error || !data?.length) return;
  if (!ingest(table, data[0])) return;
  const spec = TABLE_SPECS[table];
  queueApply(spec.child ? 'fonts' : spec.entity, String(spec.child ? data[0].font_id : data[0].id));
}

function queueApply(entity, id) {
  pendingApply.add(k2(entity, id));
  if (!applyTimer) applyTimer = setTimeout(applyPending, APPLY_DELAY_MS);
}

function applyPending() {
  applyTimer = null;
  const keys = [...pendingApply];
  pendingApply.clear();
  applyKeys(keys);
}

/**
 * Terapkan keadaan server (cache) ke record lokal.
 * @param {string[]} keys
 * @param {boolean} [force]  abaikan penjaga ketik (dipakai sebelum flush untuk record kotor)
 */
function applyKeys(keys, force = false) {
  const groups = new Map(); // entity → { up: [], rm: [] }
  const group = (e) => (groups.has(e) ? groups.get(e) : (groups.set(e, { up: [], rm: [] }), groups.get(e)));

  for (const key of keys) {
    const [entity, id] = split(key);
    if (!force && isHot(key)) {
      // Record sedang diedit: tunda. Bila belum ada perubahan lokal, potret keadaan lokal sekarang
      // (= keadaan server lama) sebagai base, agar ketikan berikutnya digabung 3 arah dengan benar.
      if (entity !== PREFS && !dirtyOf(entity).has(id) && !bases.has(key)) bases.set(key, storage.get(entity, id) ?? null);
      deferred.add(key);
      continue;
    }
    deferred.delete(key);
    if (entity === PREFS) {
      if (dirtyOf(PREFS).has(id)) continue; // perubahan lokal belum terkirim menang (LWW)
      const cur = settingsCache.get(id);
      const local = storage.getPref(id, undefined);
      if (!same(local, cur?.value)) storage.applyRemotePref(id, cur ? cur.value : undefined);
      continue;
    }
    const remote = composeFromCache(entity, id);
    const local = storage.get(entity, id);
    if (dirtyOf(entity).has(id)) {
      if (!remote) {
        // Dihapus di perangkat lain → penghapusan menang.
        dirtyOf(entity).delete(id);
        bases.delete(key);
        syncedOf(entity).delete(id);
        if (local) group(entity).rm.push(id);
      } else if (local) {
        const merged = mergeRecord(bases.get(key) ?? null, local, remote);
        bases.set(key, remote);
        group(entity).up.push(merged);
      } else bases.set(key, remote); // dihapus lokal, belum terkirim → hapus tetap dikirim
      continue;
    }
    bases.delete(key);
    if (remote) {
      syncedOf(entity).add(id);
      if (!local || !same(local, remote)) group(entity).up.push(remote);
    } else {
      syncedOf(entity).delete(id);
      if (local) group(entity).rm.push(id);
    }
  }
  for (const [entity, { up, rm }] of groups) storage.applyRemote(entity, up, rm);
  if (groups.size) {
    persistJournal();
    setStatus({ pending: pendingCount() });
  }
  if (deferred.size && !deferTimer) deferTimer = setTimeout(retryDeferred, 1000);
}

function retryDeferred() {
  deferTimer = null;
  if (!deferred.size) return;
  for (const key of deferred) pendingApply.add(key);
  deferred.clear();
  applyPending();
}

// ---------------------------------------------------------------------------
// Boot / stop
// ---------------------------------------------------------------------------
/** Peran efektif = yang lebih rendah antara peran aplikasi dan peran server. */
function effectiveRole(serverRole) {
  const app = getSession()?.role ?? null;
  if (!app || !serverRole) return null;
  if (app === 'team' || serverRole === 'team') return 'team';
  return 'admin';
}

/** Selesai saat login Supabase Auth milik akun env (bila ada) tuntas. */
export const authReady = () => Promise.resolve(authLink);

async function alignAuth() {
  try {
    await authLink;
    const email = getSession()?.email?.toLowerCase() ?? null;
    const { data } = await client.auth.getSession();
    const sbEmail = data?.session?.user?.email?.toLowerCase() ?? null;
    if (sbEmail && sbEmail !== email) await client.auth.signOut({ scope: 'local' });
  } catch {
    /* Auth opsional */
  }
}

async function whoami() {
  const { data, error } = await client.rpc('foundry_whoami');
  if (error) throw dbError(error);
  return data ?? {};
}

function subscribeChannel(my) {
  const ch = client.channel(`inviline-foundry-db-${CLIENT_ID}`);
  for (const table of readableTables()) ch.on('postgres_changes', { event: '*', schema: 'public', table }, onEvent);
  ch.subscribe((s) => {
    if (my !== gen) return;
    if (s === 'SUBSCRIBED') {
      const wasDropped = dropped;
      dropped = false;
      if (wasDropped && hydrated) resync();
      else if (hydrated) setStatus({ state: 'LIVE' });
    } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') {
      dropped = true;
      if (status.state !== 'ERROR') setStatus({ state: 'OFFLINE' });
    }
  });
  channel = ch;
}

async function boot(my, injected) {
  try {
    client = injected ?? (await getSupabase());
    if (my !== gen) return;
    if (!client) throw Object.assign(new Error('NETWORK'), { code: 'NETWORK' });
    setStatus({ state: 'CONNECTING', issue: null });
    await alignAuth();
    let who = await whoami();
    if (my !== gen) return;
    let issue = null;
    if (!who.role && who.source !== 'ANON') {
      // Login Supabase Auth tanpa app_metadata.role → keluar & pakai anon key.
      issue = 'AUTH_NO_ROLE';
      // Akun yang login lewat Supabase (mis. reviewer) tetap butuh sesi Auth untuk modul setoran.
      if (getSession()?.source === 'SUPABASE') {
        setStatus({ state: 'ERROR', issue, serverRole: null, roleSource: who.source ?? null, role: null });
        return;
      }
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
      who = await whoami();
      if (my !== gen) return;
    }
    const role = effectiveRole(who.role);
    const appRole = getSession()?.role ?? null;
    setStatus({ serverRole: who.role ?? null, roleSource: who.source ?? null, role, roleMismatch: Boolean(appRole && who.role && appRole === 'admin' && who.role !== 'admin'), issue });
    if (!role) {
      setStatus({ state: 'ERROR', issue: 'NO_ACCESS' });
      return;
    }
    dropped = false;
    buffer = [];
    subscribeChannel(my);
    await hydrate(my);
  } catch (e) {
    if (my !== gen) return;
    const code = e?.code ?? 'UNKNOWN';
    reportError(code);
    if (code === 'SCHEMA_MISSING' || code === 'POLICY') {
      setStatus({ state: 'ERROR', issue: code === 'POLICY' ? 'NO_ACCESS' : code });
      return;
    }
    // Jaringan / sementara → coba lagi dengan backoff; data tetap aman di cache lokal + jurnal.
    setStatus({ state: 'OFFLINE' });
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      if (my === gen) restart(injected);
    }, retryMs);
    retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
  }
}

function teardown() {
  gen += 1;
  hydrated = false;
  buffer = [];
  clearTimeout(flushTimer);
  clearTimeout(retryTimer);
  clearTimeout(applyTimer);
  clearTimeout(deferTimer);
  clearTimeout(resyncTimer);
  flushTimer = retryTimer = applyTimer = deferTimer = resyncTimer = null;
  pendingApply.clear();
  deferred.clear();
  if (channel && client) {
    try {
      client.removeChannel(channel);
    } catch {
      /* abaikan */
    }
  }
  channel = null;
}

let injectedClient = null;
function restart(injected = injectedClient) {
  teardown();
  const my = gen;
  boot(my, injected);
}

/**
 * Mulai Real-Time Database untuk sesi login aktif. Mengembalikan fungsi berhenti.
 * @param {{client?: object}} [opts]  client = klien Supabase tiruan (uji otomatis)
 */
export function startRealtime({ client: injected = null } = {}) {
  if (!injected && !isSupabaseConfigured()) {
    setStatus({ state: 'OFF' });
    return () => {};
  }
  injectedClient = injected;
  if (injected) setStatus({ configured: true });
  installHook();
  restart(injected);
  const my = gen;
  return () => {
    if (my === gen) stopRealtime();
  };
}

export function stopRealtime() {
  teardown();
  setStatus({ state: status.configured ? 'CONNECTING' : 'OFF', role: null, serverRole: null, roleSource: null, roleMismatch: false });
}

/** Ambil ulang seluruh data dari database (mis. setelah offline lama). */
export function resyncNow() {
  if (!status.configured) return;
  restart();
}

/** Kirim perubahan tertunda sekarang (tanpa menunggu debounce). */
export function flushNow() {
  return flush();
}

/**
 * Migrasi ulang snapshot Storage lama (`workspace/state.json`) ke database — khusus admin.
 * Hanya menambah record yang belum ada / lebih baru; tidak menghapus apa pun.
 * @returns {Promise<{snapshot: number}>}
 */
export async function runLegacyMigration() {
  if (!hydrated || !canDb(status.role, SETTINGS, 'insert', MIGRATION_KEY)) throw Object.assign(new Error('POLICY'), { code: 'POLICY' });
  setStatus({ migration: 'RUNNING' });
  const snapshot = await readLegacySnapshot();
  let n = 0;
  if (snapshot) {
    const summary = storage.importBackup(snapshot, { mode: 'newer' });
    n = Object.values(summary).reduce((a, x) => a + x, 0);
  }
  await flush();
  migrationPending = { snapshot: n, local: 0 };
  const info = await writeMigrationMarker();
  if (!info) setStatus({ migration: 'UNKNOWN' });
  return { snapshot: n, found: Boolean(snapshot) };
}

// ---------------------------------------------------------------------------
// Integrasi browser & sesi
// ---------------------------------------------------------------------------
if (isSupabaseConfigured()) {
  installHook();
  // Login Admin/Tim berhasil → ikut login Supabase Auth (bila user Auth dengan email yang sama ada).
  onCredentialLogin(({ email, password }) => {
    authLink = (async () => {
      const c = await getSupabase();
      if (!c) return;
      try {
        const { data } = await c.auth.getSession();
        if (data?.session?.user?.email?.toLowerCase() === String(email).toLowerCase()) return;
        if (data?.session) await c.auth.signOut({ scope: 'local' });
        await c.auth.signInWithPassword({ email, password });
      } catch {
        /* tidak ada user Auth → anon key (foundry_config.anon_role) */
      }
    })();
  });
  // Logout → putuskan database & keluar dari Supabase Auth.
  subscribeSession((s) => {
    if (s) return;
    stopRealtime();
    getSupabase()
      .then((c) => c?.auth.signOut({ scope: 'local' }))
      .catch(() => {});
  });
}

if (hasWindow) {
  window.addEventListener('online', () => {
    if (status.configured && status.state === 'OFFLINE') resyncNow();
  });
  window.addEventListener('focusout', () => setTimeout(retryDeferred, 50));
  document.addEventListener?.('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}
