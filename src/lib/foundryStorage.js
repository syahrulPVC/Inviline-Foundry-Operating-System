/**
 * foundryStorage — lapisan cloud storage (Supabase Storage) Inviline Foundry OS.
 *
 * Fitur:
 *  - Snapshot workspace JSON (`workspace/state.json`): Sync Now (push) & Pull from Cloud,
 *    sehingga data tidak lagi dibatasi kuota localStorage (5–10 MB).
 *  - Aset biner: font (`fonts/<fontId>/<styleId>/…`), paket rilis (`releases/<fontId>/…`),
 *    dan backup JSON (`backups/…`) — upload / list / download / delete.
 *
 * Bila Supabase tidak dikonfigurasi: snapshot/backup cloud melempar `NOT_CONFIGURED`, aset
 * (upload/list/download/delete) memakai IndexedDB lokal, dan data workspace tetap di
 * localStorage seperti sebelumnya — dengan guard peran yang sama.
 *
 * Hak akses (lapisan service — dicek ulang terhadap sesi aktif di setiap operasi):
 *  - admin: baca, upload, sync, timpa, dan hapus di semua path.
 *  - team : baca semua; upload font produksi/QC & spesimen/aset rilis (rilis tanpa timpa);
 *           pull snapshot hanya mode gabung (merge). DIBLOKIR: push/timpa snapshot workspace,
 *           pull mode ganti, hapus snapshot/backup, dan hapus/purge arsip rilis & file font.
 *
 * Catatan keamanan: guard di sini adalah guard aplikasi. Penegakan sesungguhnya di server
 * wajib lewat RLS policy bucket (lihat `supabase/storage-policies.sql`).
 */
import storage from '../services/storageService.js';
import { getSession } from '../services/authService.js';
import { getSupabase, isSupabaseConfigured, storageBackend, supabaseConfig, supabaseHost } from './supabase.js';

// ---------------------------------------------------------------------------
// Konstanta & kode
// ---------------------------------------------------------------------------
export const WORKSPACE_PATH = 'workspace/state.json';
export const ROOTS = { fonts: 'fonts', releases: 'releases', backups: 'backups', workspace: 'workspace' };
export const ASSET_EXTENSIONS = ['.otf', '.ttf', '.woff2', '.zip', '.pdf', '.png', '.csv'];
export const ASSET_MAX_BYTES = 50 * 1024 * 1024;

/** Aksi storage → kunci i18n `storage.action_<id>`. */
export const STORAGE_ACTIONS = ['read', 'upload', 'overwrite', 'delete', 'sync_push', 'pull_replace', 'pull_merge', 'backup_write'];

/** Kode error → kunci i18n `storage.err_<code>`. */
export const STORAGE_ERRORS = [
  'NOT_CONFIGURED',
  'FORBIDDEN',
  'POLICY',
  'BUCKET_MISSING',
  'NOT_FOUND',
  'EXISTS',
  'FILE_TYPE',
  'FILE_TOO_LARGE',
  'INVALID_SNAPSHOT',
  'NETWORK',
  'UNKNOWN',
];

const fail = (code, cause) => Object.assign(new Error(code), { code, cause });

// ---------------------------------------------------------------------------
// Kebijakan peran
// ---------------------------------------------------------------------------
const rootOf = (path) => String(path ?? '').split('/')[0];

/**
 * Apakah peran boleh menjalankan aksi storage pada path tertentu?
 * @param {'admin'|'team'|null|undefined} role
 * @param {string} action  salah satu STORAGE_ACTIONS
 * @param {string} [path]
 */
export function canStorage(role, action, path = '') {
  if (role === 'admin') return true;
  if (role !== 'team') return false;
  const root = rootOf(path);
  switch (action) {
    case 'read':
    case 'pull_merge':
      return true;
    case 'upload':
      return root === ROOTS.fonts || root === ROOTS.releases;
    case 'overwrite':
      // Tim boleh memperbarui file font produksi/QC miliknya, bukan arsip rilis/snapshot/pengaturan inti.
      return root === ROOTS.fonts;
    default:
      // delete, sync_push, pull_replace, backup_write
      return false;
  }
}

const currentRole = () => getSession()?.role ?? null;

function guard(action, path) {
  if (!canStorage(currentRole(), action, path)) throw fail('FORBIDDEN');
}

// ---------------------------------------------------------------------------
// Status (untuk badge/panel; dipakai via useSyncExternalStore)
// ---------------------------------------------------------------------------
const STATUS_KEY = 'inviline.v1.__cloud';
const listeners = new Set();

function readPersisted() {
  try {
    return JSON.parse(window.localStorage.getItem(STATUS_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

let status = {
  backend: storageBackend(),
  bucket: supabaseConfig.bucket,
  host: supabaseHost(),
  issue: supabaseConfig.issue,
  busy: null, // 'push' | 'pull' | 'backup' | null
  lastError: null,
  lastSyncAt: null,
  lastPullAt: null,
  autoSync: false,
  ...pick(readPersisted(), ['lastSyncAt', 'lastPullAt', 'autoSync']),
};

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

function setStatus(patch) {
  status = { ...status, ...patch };
  try {
    window.localStorage.setItem(STATUS_KEY, JSON.stringify(pick(status, ['lastSyncAt', 'lastPullAt', 'autoSync'])));
  } catch {
    /* kuota penuh — status tetap di memori */
  }
  listeners.forEach((fn) => fn());
}

export const getStorageStatus = () => status;
export const subscribeStorageStatus = (fn) => (listeners.add(fn), () => listeners.delete(fn));

// ---------------------------------------------------------------------------
// Helper Supabase
// ---------------------------------------------------------------------------
async function bucket() {
  if (!isSupabaseConfigured()) throw fail('NOT_CONFIGURED');
  const client = await getSupabase();
  if (!client) throw fail('NETWORK');
  return client.storage.from(supabaseConfig.bucket);
}

/** Petakan error Supabase Storage → kode aplikasi. */
function mapError(error) {
  if (!error) return fail('UNKNOWN');
  if (error.code && STORAGE_ERRORS.includes(error.code)) return error;
  const msg = String(error.message ?? error.error ?? '').toLowerCase();
  const sc = String(error.statusCode ?? error.status ?? '');
  if (/bucket not found/.test(msg)) return fail('BUCKET_MISSING', error);
  if (sc === '409' || /already exists|duplicate/.test(msg)) return fail('EXISTS', error);
  if (sc === '404' || /not found|object not found/.test(msg)) return fail('NOT_FOUND', error);
  if (sc === '401' || sc === '403' || /row-level security|unauthorized|permission|policy/.test(msg)) return fail('POLICY', error);
  if (/fetch|network|failed to load|timeout/.test(msg)) return fail('NETWORK', error);
  return fail('UNKNOWN', error);
}

async function run(fn) {
  try {
    const { data, error } = await fn(await bucket());
    if (error) throw mapError(error);
    return data;
  } catch (e) {
    throw mapError(e);
  }
}

/** Nama file aman untuk path bucket. */
export function safeName(name) {
  const base = String(name ?? 'file').normalize('NFKD').replace(/[^\w.\-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|-+$/g, '');
  return base.slice(0, 120) || 'file';
}
const safeSeg = (s) => safeName(s).replace(/\./g, '_');

export const fontFolder = (fontId, styleId) => `${ROOTS.fonts}/${safeSeg(fontId)}/${safeSeg(styleId)}`;
export const releaseFolder = (releaseId) => `${ROOTS.releases}/${safeSeg(releaseId)}`;

const extOf = (name) => (String(name).match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

export function validateAsset(file) {
  if (!file) throw fail('FILE_TYPE');
  if (!ASSET_EXTENSIONS.includes(extOf(file.name))) throw fail('FILE_TYPE');
  if (file.size > ASSET_MAX_BYTES) throw fail('FILE_TOO_LARGE');
}

// ---------------------------------------------------------------------------
// Fallback lokal aset (IndexedDB) — dipakai bila Supabase tidak dikonfigurasi.
// ---------------------------------------------------------------------------
const LOCAL_DB = 'inviline-assets';
const LOCAL_STORE = 'assets';

function openLocalDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(fail('NETWORK'));
    const req = indexedDB.open(LOCAL_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(LOCAL_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function localTx(mode, fn) {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(LOCAL_STORE, mode);
    const req = fn(t.objectStore(LOCAL_STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  });
}

const localAssets = {
  async put(path, body, upsert) {
    if (!upsert && (await localTx('readonly', (s) => s.getKey(path))) !== undefined) throw fail('EXISTS');
    const blob = body instanceof Blob ? body : new Blob([body]);
    await localTx('readwrite', (s) => s.put({ blob, size: blob.size, updatedAt: new Date().toISOString() }, path));
  },
  async list(folder) {
    const prefix = `${folder}/`;
    const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
    const db = await openLocalDb();
    return new Promise((resolve, reject) => {
      const out = [];
      const req = db.transaction(LOCAL_STORE).objectStore(LOCAL_STORE).openCursor(range);
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return resolve(out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))));
        const rest = String(cur.key).slice(prefix.length);
        if (!rest.includes('/')) out.push({ name: rest, path: cur.key, size: cur.value.size, updatedAt: cur.value.updatedAt });
        cur.continue();
      };
      req.onerror = () => reject(req.error);
    });
  },
  async get(path) {
    const rec = await localTx('readonly', (s) => s.get(path));
    if (!rec) throw fail('NOT_FOUND');
    return rec.blob;
  },
  async remove(paths) {
    await localTx('readwrite', (s) => paths.forEach((p) => s.delete(p)));
  },
};

// ---------------------------------------------------------------------------
// Aset generik (Supabase bila dikonfigurasi, selain itu IndexedDB lokal)
// ---------------------------------------------------------------------------
/**
 * Upload file ke path. `upsert` = timpa bila ada (butuh hak `overwrite`).
 * @param {string} path
 * @param {Blob|ArrayBuffer} body
 * @param {{upsert?: boolean, contentType?: string}} [opts]
 */
export async function uploadAsset(path, body, { upsert = false, contentType } = {}) {
  guard('upload', path);
  if (upsert) guard('overwrite', path);
  if (!isSupabaseConfigured()) {
    await localAssets.put(path, body, upsert).catch((e) => Promise.reject(mapError(e)));
    return path;
  }
  await run((b) => b.upload(path, body, { upsert, contentType: contentType || body?.type || 'application/octet-stream', cacheControl: '3600' }));
  return path;
}

/**
 * Daftar file di folder (non-rekursif). Mengembalikan { name, path, size, updatedAt }.
 * @param {string} folder
 */
export async function listAssets(folder) {
  guard('read', folder);
  if (!isSupabaseConfigured()) return localAssets.list(folder).catch((e) => Promise.reject(mapError(e)));
  const rows = await run((b) => b.list(folder, { limit: 1000, sortBy: { column: 'updated_at', order: 'desc' } }));
  return (rows ?? [])
    .filter((r) => r.id && r.name !== '.emptyFolderPlaceholder')
    .map((r) => ({
      name: r.name,
      path: `${folder}/${r.name}`,
      size: r.metadata?.size ?? null,
      updatedAt: r.updated_at ?? r.created_at ?? null,
    }));
}

/** @returns {Promise<Blob>} */
export async function downloadAsset(path) {
  guard('read', path);
  if (!isSupabaseConfigured()) return localAssets.get(path).catch((e) => Promise.reject(mapError(e)));
  return run((b) => b.download(path));
}

/** Unduh aset lalu picu "Save as" di browser. */
export async function saveAssetAs(path) {
  const blob = await downloadAsset(path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = path.split('/').pop();
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Hapus satu atau beberapa path (khusus admin). */
export async function deleteAssets(paths) {
  const list = [].concat(paths).filter(Boolean);
  for (const p of list) guard('delete', p);
  if (!list.length) return 0;
  if (!isSupabaseConfigured()) await localAssets.remove(list).catch((e) => Promise.reject(mapError(e)));
  else await run((b) => b.remove(list));
  return list.length;
}

// ---------------------------------------------------------------------------
// Font biner (dipakai pipeline upload & runtime)
// ---------------------------------------------------------------------------
/**
 * Unggah file font hasil upload & X-Ray ke `fonts/<fontId>/<styleId>/<file>`.
 * Diam-diam dilewati (null) bila Supabase tidak dikonfigurasi — IndexedDB tetap jadi sumber lokal.
 */
export async function uploadFontBinary(fontId, styleId, buffer, fileName) {
  if (!isSupabaseConfigured()) return null;
  const path = `${fontFolder(fontId, styleId)}/${safeName(fileName)}`;
  const ext = extOf(fileName);
  const contentType = ext === '.woff2' ? 'font/woff2' : ext === '.otf' ? 'font/otf' : ext === '.ttf' ? 'font/ttf' : 'application/octet-stream';
  return uploadAsset(path, new Blob([buffer], { type: contentType }), { upsert: true, contentType });
}

/** Versi fire-and-forget untuk pipeline: tidak pernah melempar; error dicatat di status. */
export function queueFontUpload(fontId, styleId, buffer, fileName) {
  if (!isSupabaseConfigured()) return Promise.resolve(null);
  return uploadFontBinary(fontId, styleId, buffer, fileName).catch((e) => {
    setStatus({ lastError: e.code ?? 'UNKNOWN' });
    return null;
  });
}

/**
 * Ambil file font terbaru untuk binary_key `<fontId>:<styleId>` dari cloud
 * (fallback bila IndexedDB perangkat ini kosong). null bila tidak ada/tidak dikonfigurasi.
 */
export async function fetchFontBinary(binaryKey) {
  if (!isSupabaseConfigured() || !binaryKey) return null;
  const [fontId, styleId] = String(binaryKey).split(':');
  if (!fontId || !styleId) return null;
  try {
    const [latest] = await listAssets(fontFolder(fontId, styleId));
    if (!latest) return null;
    const blob = await downloadAsset(latest.path);
    return { buffer: await blob.arrayBuffer(), fileName: latest.name };
  } catch {
    return null;
  }
}

/**
 * Hapus file font di cloud saat font/style dihapus. Khusus admin; untuk tim dilewati
 * (file tetap diarsipkan di cloud) agar hapus lokal tetap berjalan.
 * @returns {Promise<'DELETED'|'SKIPPED'>}
 */
export async function removeFontBinaries(fontId, styleId = null) {
  if (!isSupabaseConfigured() || !canStorage(currentRole(), 'delete', ROOTS.fonts)) return 'SKIPPED';
  try {
    const folders = styleId
      ? [fontFolder(fontId, styleId)]
      : (await run((b) => b.list(`${ROOTS.fonts}/${safeSeg(fontId)}`, { limit: 1000 })))
          .filter((r) => !r.id) // entri folder tidak punya id
          .map((r) => `${ROOTS.fonts}/${safeSeg(fontId)}/${r.name}`);
    const paths = [];
    for (const f of folders) paths.push(...(await listAssets(f)).map((x) => x.path));
    await deleteAssets(paths);
    return 'DELETED';
  } catch {
    return 'SKIPPED';
  }
}

// ---------------------------------------------------------------------------
// Snapshot workspace
// ---------------------------------------------------------------------------
const toJsonBlob = (obj) => new Blob([JSON.stringify(obj)], { type: 'application/json' });

/** Sync Now — tulis snapshot lokal ke `workspace/state.json` (khusus admin). */
export async function pushWorkspace() {
  guard('sync_push', WORKSPACE_PATH);
  guard('overwrite', WORKSPACE_PATH);
  setStatus({ busy: 'push', lastError: null });
  try {
    const snapshot = { ...storage.exportBackup(), synced_by: getSession()?.email ?? null };
    await run((b) => b.upload(WORKSPACE_PATH, toJsonBlob(snapshot), { upsert: true, contentType: 'application/json', cacheControl: '0' }));
    setStatus({ busy: null, lastSyncAt: snapshot.exported_at });
    return snapshot.exported_at;
  } catch (e) {
    setStatus({ busy: null, lastError: e.code ?? 'UNKNOWN' });
    throw e;
  }
}

/** Info snapshot cloud (waktu ubah & ukuran) atau null bila belum ada. */
export async function remoteWorkspaceInfo() {
  const rows = await listAssets(ROOTS.workspace);
  return rows.find((r) => r.path === WORKSPACE_PATH) ?? null;
}

async function readJson(path) {
  const blob = await downloadAsset(path);
  try {
    return JSON.parse(await blob.text());
  } catch {
    throw fail('INVALID_SNAPSHOT');
  }
}

/**
 * Pull from Cloud. `replace` (admin) menimpa data lokal; `merge` (tim & admin)
 * hanya menambah/memperbarui record berdasarkan id.
 * @param {{mode?: 'replace'|'merge'}} [opts]
 */
export async function pullWorkspace({ mode = 'merge' } = {}) {
  guard(mode === 'replace' ? 'pull_replace' : 'pull_merge', WORKSPACE_PATH);
  setStatus({ busy: 'pull', lastError: null });
  try {
    const snapshot = await readJson(WORKSPACE_PATH);
    let summary;
    try {
      summary = storage.importBackup(snapshot, { mode });
    } catch (e) {
      throw e.code === 'BACKUP_NEWER' ? e : fail('INVALID_SNAPSHOT', e);
    }
    setStatus({ busy: null, lastPullAt: new Date().toISOString() });
    return summary;
  } catch (e) {
    setStatus({ busy: null, lastError: e.code ?? 'UNKNOWN' });
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Backup cloud (khusus admin untuk tulis/hapus/restore)
// ---------------------------------------------------------------------------
export async function saveCloudBackup() {
  guard('backup_write', ROOTS.backups);
  setStatus({ busy: 'backup', lastError: null });
  try {
    const backup = storage.exportBackup();
    const path = `${ROOTS.backups}/inviline-backup-${stamp()}.json`;
    await run((b) => b.upload(path, toJsonBlob(backup), { upsert: false, contentType: 'application/json' }));
    setStatus({ busy: null });
    return path;
  } catch (e) {
    setStatus({ busy: null, lastError: e.code ?? 'UNKNOWN' });
    throw e;
  }
}

export const listCloudBackups = () => listAssets(ROOTS.backups);

export async function restoreCloudBackup(path) {
  guard('pull_replace', path);
  return storage.importBackup(await readJson(path), { mode: 'replace' });
}

// ---------------------------------------------------------------------------
// Auto-sync (admin): push snapshot beberapa detik setelah perubahan data lokal.
// ---------------------------------------------------------------------------
let autoTimer = null;
let autoUnsub = null;
const AUTO_DELAY = 5000;

export function setAutoSync(on) {
  setStatus({ autoSync: Boolean(on) });
}

/** Mulai pengamat auto-sync. Mengembalikan fungsi berhenti. */
export function startAutoSync() {
  autoUnsub?.();
  autoUnsub = storage.subscribe((entity) => {
    if (String(entity).startsWith('__') || !status.autoSync || !isSupabaseConfigured()) return;
    if (!canStorage(currentRole(), 'sync_push', WORKSPACE_PATH)) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => {
      if (status.busy) return;
      pushWorkspace().catch(() => {});
    }, AUTO_DELAY);
  });
  return () => {
    clearTimeout(autoTimer);
    autoUnsub?.();
    autoUnsub = null;
  };
}
