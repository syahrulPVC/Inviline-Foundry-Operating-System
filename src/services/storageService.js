/**
 * storageService — abstraksi penyimpanan Inviline Foundry OS.
 *
 * Fase 1: localStorage (satu key per entitas) + Export/Import backup JSON.
 * Semua UI hanya bicara ke API di bawah ini (list/get/create/update/remove),
 * sehingga di fase berikutnya adapter bisa diganti ke database tim
 * (REST/Supabase/Postgres) tanpa menyentuh komponen.
 *
 * Bentuk record seragam: { id, created_at, updated_at, ...fields }.
 */
import { ENTITY_NAMES, SCHEMA_VERSION } from '../data/schema.js';
import { migrateData, normalizeFont } from '../data/migrations.js';

const PREFIX = 'inviline.v1.';
const META_KEY = `${PREFIX}__meta`;
const PREFS_KEY = `${PREFIX}__prefs`;

// ---------------------------------------------------------------------------
// Adapter: localStorage (dengan fallback in-memory bila tidak tersedia).
// ---------------------------------------------------------------------------
function createLocalAdapter() {
  const memory = new Map();
  const ls = (() => {
    try {
      const k = '__inviline_probe__';
      window.localStorage.setItem(k, '1');
      window.localStorage.removeItem(k);
      return window.localStorage;
    } catch {
      return null;
    }
  })();
  return {
    /** true bila kuota localStorage pernah penuh — sebagian data hanya ada di memori. */
    quotaExceeded: false,
    read(key) {
      // Key yang gagal ditulis karena kuota penuh disimpan di memori (lebih baru dari localStorage).
      const raw = memory.has(key) ? memory.get(key) : ls ? ls.getItem(key) : null;
      if (raw == null) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },
    write(key, value) {
      const raw = JSON.stringify(value);
      if (!ls) return void memory.set(key, raw);
      try {
        ls.setItem(key, raw);
        memory.delete(key);
      } catch {
        // QuotaExceededError (batas 5–10 MB): simpan di memori agar sesi tetap jalan;
        // Supabase Storage (Sync Now) menjadi tempat persisten bila dikonfigurasi.
        memory.set(key, raw);
        if (!this.quotaExceeded) {
          this.quotaExceeded = true;
          emit('__quota');
        }
      }
    },
    remove(key) {
      memory.delete(key);
      if (ls) ls.removeItem(key);
    },
  };
}

let adapter = createLocalAdapter();
const listeners = new Set();
const cache = new Map();

function assertEntity(entity) {
  if (!ENTITY_NAMES.includes(entity)) {
    throw new Error(`Entitas tidak dikenal: "${entity}". Pilihan: ${ENTITY_NAMES.join(', ')}`);
  }
}

function load(entity) {
  if (!cache.has(entity)) cache.set(entity, adapter.read(PREFIX + entity) ?? []);
  return cache.get(entity);
}

function save(entity, rows) {
  cache.set(entity, rows);
  adapter.write(PREFIX + entity, rows);
  emit(entity);
}

function emit(entity) {
  for (const fn of listeners) fn(entity);
}

export function newId(prefix = 'id') {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}

const now = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// CRUD API
// ---------------------------------------------------------------------------
export const storage = {
  list(entity, predicate) {
    assertEntity(entity);
    const rows = load(entity);
    return predicate ? rows.filter(predicate) : rows.slice();
  },

  get(entity, id) {
    assertEntity(entity);
    return load(entity).find((r) => r.id === id) ?? null;
  },

  create(entity, fields) {
    assertEntity(entity);
    const ts = now();
    const record = { id: fields.id ?? newId(entity.slice(0, 4)), created_at: ts, updated_at: ts, ...fields };
    save(entity, [...load(entity), record]);
    return record;
  },

  update(entity, id, patch) {
    assertEntity(entity);
    let updated = null;
    const rows = load(entity).map((r) => {
      if (r.id !== id) return r;
      updated = { ...r, ...patch, id: r.id, created_at: r.created_at, updated_at: now() };
      return updated;
    });
    if (!updated) throw new Error(`${entity}/${id} tidak ditemukan`);
    save(entity, rows);
    return updated;
  },

  remove(entity, id) {
    assertEntity(entity);
    save(entity, load(entity).filter((r) => r.id !== id));
  },

  /** Ganti seluruh isi entitas (dipakai import). */
  replaceAll(entity, rows) {
    assertEntity(entity);
    save(entity, rows);
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  meta() {
    return adapter.read(META_KEY) ?? { schema_version: SCHEMA_VERSION, initialized_at: null };
  },

  /**
   * Naikkan data lokal ke SCHEMA_VERSION terbaru bila perlu. Dipanggil sekali
   * saat aplikasi dibuka. Mengembalikan versi asal.
   */
  migrateIfNeeded() {
    const meta = this.meta();
    const from = meta.schema_version ?? 1;
    // `seeded_at` = penanda workspace lama (sebelum data contoh dihapus).
    if (!(meta.initialized_at || meta.seeded_at) || from >= SCHEMA_VERSION) return from;
    const data = {};
    for (const entity of ENTITY_NAMES) data[entity] = load(entity);
    const migrated = migrateData(data, from);
    for (const entity of ENTITY_NAMES) save(entity, migrated[entity] ?? []);
    adapter.write(META_KEY, { ...meta, schema_version: SCHEMA_VERSION, migrated_from: from, migrated_at: now() });
    return from;
  },

  /**
   * Tandai workspace sebagai terinisialisasi (sekali saja). TIDAK mengisi data
   * apa pun — aplikasi production selalu dimulai dari kondisi bersih (0 data).
   */
  initIfNeeded() {
    const meta = this.meta();
    if (meta.initialized_at || meta.seeded_at) return false;
    adapter.write(META_KEY, { schema_version: SCHEMA_VERSION, initialized_at: now() });
    return true;
  },

  // -------------------------------------------------------------------------
  // Preferensi pengguna (bahasa UI, dsb.) — bukan entitas, tapi ikut backup.
  // -------------------------------------------------------------------------
  getPref(key, fallback = null) {
    const prefs = adapter.read(PREFS_KEY) ?? {};
    return key in prefs ? prefs[key] : fallback;
  },

  setPref(key, value) {
    const prefs = adapter.read(PREFS_KEY) ?? {};
    adapter.write(PREFS_KEY, { ...prefs, [key]: value });
    emit('__prefs');
  },

  prefs() {
    return adapter.read(PREFS_KEY) ?? {};
  },

  resetAll() {
    for (const entity of ENTITY_NAMES) {
      adapter.remove(PREFIX + entity);
      cache.delete(entity);
      emit(entity);
    }
    adapter.remove(META_KEY);
  },

  // -------------------------------------------------------------------------
  // Backup JSON
  // -------------------------------------------------------------------------
  exportBackup() {
    const data = {};
    for (const entity of ENTITY_NAMES) data[entity] = load(entity);
    return {
      app: 'inviline-foundry-os',
      schema_version: SCHEMA_VERSION,
      exported_at: now(),
      prefs: this.prefs(),
      data,
    };
  },

  downloadBackup() {
    const backup = this.exportBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inviline-backup-${backup.exported_at.slice(0, 19).replace(/[:T]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  },

  /**
   * @param {object|string} backup  hasil exportBackup() (objek atau teks JSON)
   * @param {{mode?: 'replace'|'merge'}} opts  merge = upsert berdasarkan id
   */
  importBackup(backup, { mode = 'replace' } = {}) {
    const parsed = typeof backup === 'string' ? JSON.parse(backup) : backup;
    if (!parsed || parsed.app !== 'inviline-foundry-os' || typeof parsed.data !== 'object') {
      throw Object.assign(new Error('File bukan backup Inviline Foundry OS yang valid.'), { code: 'BACKUP_INVALID', params: {} });
    }
    if (parsed.schema_version > SCHEMA_VERSION) {
      throw Object.assign(new Error(`Backup memakai skema v${parsed.schema_version}, aplikasi ini v${SCHEMA_VERSION}. Perbarui aplikasi dulu.`), {
        code: 'BACKUP_NEWER',
        params: { backup: parsed.schema_version, app: SCHEMA_VERSION },
      });
    }
    // Backup lama (mis. v1) dinaikkan ke skema terbaru sebelum disimpan.
    const fromVersion = parsed.schema_version ?? 1;
    const raw = fromVersion < SCHEMA_VERSION ? migrateData(parsed.data, fromVersion) : parsed.data;
    // Rapikan record font (idempoten): kategori, jadwal, kanal, style yang hilang/salah bentuk.
    const data = Array.isArray(raw.fonts) ? { ...raw, fonts: raw.fonts.map((f) => normalizeFont(f, raw.font_releases_and_xray ?? [])) } : raw;
    const summary = {};
    for (const entity of ENTITY_NAMES) {
      const incoming = Array.isArray(data[entity]) ? data[entity] : [];
      if (mode === 'merge') {
        const byId = new Map(load(entity).map((r) => [r.id, r]));
        for (const r of incoming) byId.set(r.id, r);
        save(entity, [...byId.values()]);
      } else {
        save(entity, incoming);
      }
      summary[entity] = incoming.length;
    }
    if (parsed.prefs && typeof parsed.prefs === 'object') adapter.write(PREFS_KEY, { ...this.prefs(), ...parsed.prefs });
    const prev = this.meta();
    adapter.write(META_KEY, { schema_version: SCHEMA_VERSION, initialized_at: prev.initialized_at ?? prev.seeded_at ?? now() });
    emit('__prefs');
    return summary;
  },

  /** Kesehatan penyimpanan lokal: { quotaExceeded } — dipakai panel Storage & Sync. */
  health() {
    return { quotaExceeded: Boolean(adapter.quotaExceeded) };
  },

  /** Ganti adapter (mis. ke API tim di fase 2). Adapter: { read, write, remove }. */
  useAdapter(next) {
    adapter = next;
    cache.clear();
    for (const entity of ENTITY_NAMES) emit(entity);
  },
};

// ---------------------------------------------------------------------------
// Helper domain kecil
// ---------------------------------------------------------------------------
export function nextTrackingCode() {
  const max = storage
    .list('fonts')
    .map((f) => parseInt(String(f.tracking_code).replace(/\D/g, ''), 10))
    .filter(Number.isFinite)
    .reduce((a, b) => Math.max(a, b), 0);
  return `INV-${String(max + 1).padStart(3, '0')}`;
}

export default storage;
