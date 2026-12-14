// Uji mesin Real-Time Database (src/lib/realtimeSync.js) dengan server Supabase tiruan di memori:
// migrasi localStorage lama, auto-save + debounce, INSERT/UPDATE/DELETE dari perangkat lain,
// peredaman echo, penjaga record yang sedang diedit + merge 3 arah, offline/retry, peran Tim (RLS),
// serta round-trip pemetaan tabel. Jalankan: npm run check:realtime
import assert from 'node:assert/strict';
import storage from '../src/services/storageService.js';
import { login } from '../src/services/authService.js';
import { startRealtime, stopRealtime, getRealtimeStatus, flushNow, CLIENT_ID } from '../src/lib/realtimeSync.js';
import { DB_TABLES as T, ADMIN_ONLY_TABLES } from '../src/lib/realtimeDefs.js';
import { decomposeFont, composeFont, canonRow, same } from '../src/lib/realtimeSchema.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return;
    await sleep(25);
  }
  throw new Error(`timeout: ${label} — status ${JSON.stringify(getRealtimeStatus())}`);
}

// ---------------------------------------------------------------------------
// Server Supabase tiruan (PostgREST + Realtime + RLS sederhana)
// ---------------------------------------------------------------------------
const PK = (t) => (t === T.settings ? ['key'] : [T.styles, T.channels, T.licenses, T.royalties].includes(t) ? ['font_id', 'id'] : ['id']);
const CHILD = [T.styles, T.channels, T.licenses, T.royalties];
function makeServer() {
  const db = new Map(Object.values(T).map((t) => [t, new Map()]));
  const channels = new Set();
  const srv = { db, role: 'admin', offline: false, writes: 0 };
  const key = (t, r) => PK(t).map((c) => r[c]).join('\u0000');
  const stamp = () => new Date().toISOString().replace('Z', '+00:00'); // format server
  const emit = (table, eventType, row, old) => {
    const payload = { schema: 'public', table, commit_timestamp: stamp(), eventType, new: row ?? {}, old: old ?? {}, errors: null };
    for (const ch of channels) ch.deliver(payload);
  };
  const allowed = (t, op) => srv.role === 'admin' || (!ADMIN_ONLY_TABLES.includes(t) && !(t === T.settings && op !== 'select' && srv.lastKeyBlocked));
  srv.write = (table, row, clientId = 'other-device') => {
    const r = { ...row, client_id: clientId, server_updated_at: stamp() };
    const k = key(table, r);
    const existed = db.get(table).has(k);
    db.get(table).set(k, r);
    emit(table, existed ? 'UPDATE' : 'INSERT', r);
  };
  srv.remove = (table, pk) => {
    const k = key(table, pk);
    if (!db.get(table).delete(k)) return;
    emit(table, 'DELETE', null, Object.fromEntries(PK(table).map((c) => [c, pk[c]])));
    if (table === T.fonts) for (const c of CHILD) for (const [ck, r] of [...db.get(c)]) if (r.font_id === pk.id) srv.remove(c, r);
  };
  srv.rows = (t) => [...db.get(t).values()];
  srv.dropChannels = (down) => {
    for (const ch of channels) {
      ch.down = down;
      ch.status(down ? 'CHANNEL_ERROR' : 'SUBSCRIBED');
    }
  };

  const net = () => (srv.offline ? { message: 'TypeError: Failed to fetch', code: '' } : null);
  function query(table) {
    const st = { table, filters: [], op: 'select', rows: null, range: null };
    const run = () => {
      const e = net();
      if (e) return { data: null, error: e };
      if (!allowed(table, st.op)) {
        if (st.op === 'select') return { data: [], error: null };
        if (st.op === 'delete') return { data: [], error: null };
        return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } };
      }
      const match = (r) => st.filters.every(([c, v]) => (Array.isArray(v) ? v.includes(r[c]) : r[c] === v));
      if (st.op === 'select') {
        let out = srv.rows(table).filter(match);
        if (st.range) out = out.slice(st.range[0], st.range[1] + 1);
        return { data: out.map((r) => ({ ...r })), error: null };
      }
      if (st.op === 'upsert') {
        if (table === T.settings && srv.role === 'team' && st.rows.some((r) => !['trend_radar', 'cannibal_reviews'].includes(r.key)))
          return { data: null, error: { code: '42501', message: 'row-level security' } };
        srv.writes += 1;
        const out = [];
        for (const r of st.rows) {
          srv.write(table, r, r.client_id);
          out.push(db.get(table).get(key(table, r)));
        }
        return { data: out.map((r) => ({ ...r })), error: null };
      }
      if (st.op === 'delete') {
        // RLS: tim tidak boleh menghapus font yang masih punya lisensi/royalti (baris disaring).
        const hasLedger = (id) => [T.licenses, T.royalties].some((t) => srv.rows(t).some((r) => r.font_id === id));
        const gone = srv.rows(table).filter(match).filter((r) => !(srv.role === 'team' && table === T.fonts && hasLedger(r.id)));
        gone.forEach((r) => srv.remove(table, r));
        return { data: gone, error: null };
      }
      return { data: null, error: { message: 'bad op' } };
    };
    const q = {
      select() {
        return q;
      },
      order() {
        return q;
      },
      eq(c, v) {
        st.filters.push([c, v]);
        return q;
      },
      in(c, v) {
        st.filters.push([c, v]);
        return q;
      },
      range(a, b) {
        st.range = [a, b];
        return q;
      },
      upsert(rows) {
        st.op = 'upsert';
        st.rows = rows;
        return q;
      },
      delete() {
        st.op = 'delete';
        return q;
      },
      then(res, rej) {
        return Promise.resolve().then(run).then(res, rej);
      },
    };
    return q;
  }

  srv.client = {
    from: query,
    rpc: async (fn) => (net() ? { data: null, error: net() } : { data: { role: srv.role, source: 'ANON', schema_version: 1 }, error: null }),
    channel() {
      const handlers = [];
      const ch = {
        on(_type, filter, cb) {
          handlers.push([filter.table, cb]);
          return ch;
        },
        subscribe(cb) {
          channels.add(ch);
          ch.status = cb;
          setTimeout(() => cb('SUBSCRIBED'), 5);
          return ch;
        },
        deliver(p) {
          if (ch.down) return; // kanal putus → event terlewat
          if (!allowed(p.table, 'select')) return;
          for (const [t, cb] of handlers) if (t === p.table) setTimeout(() => cb(p), 5);
        },
      };
      return ch;
    },
    removeChannel(ch) {
      channels.delete(ch);
    },
    auth: { getSession: async () => ({ data: { session: null } }), signOut: async () => ({}), signInWithPassword: async () => ({ error: { message: 'no user' } }) },
  };
  return srv;
}

// ---------------------------------------------------------------------------
// 0. Round-trip pemetaan
// ---------------------------------------------------------------------------
{
  const font = {
    id: 'font_rt',
    tracking_code: 'INV-009',
    name: 'Round',
    mood_tags: ['a'],
    stage_status: 'DRAFT',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    schedule: { target_launch_date: '2026-02-01', qc_pass_date: null, update_date: null },
    styles: [{ id: 's1', name: 'Regular', weight: 400, italic: false, tags: [], detected: { x: 1 } }],
    channels: [{ id: 'c1', name: 'Gumroad', group: 'MARKETPLACE', status: 'LIVE', live_date: '2026-03-01' }],
    ledger: { royalties: [{ id: 'r1', period: '2026-01', amount: 9.5 }], licenses: [{ id: 'l1', client: 'X', scopes: ['WEB'], created_at: 'not-a-date' }] },
    custom_field: { keep: true },
  };
  const parts = decomposeFont(font);
  const canon = Object.fromEntries(Object.entries(parts).map(([t, rows]) => [t, rows.map((r) => canonRow(t, { ...r, server_updated_at: 'x' }))]));
  const back = composeFont(canon[T.fonts][0], { styles: canon[T.styles], channels: canon[T.channels], licenses: canon[T.licenses], royalties: canon[T.royalties] });
  assert.ok(same(back, font), 'round-trip font ⇄ tabel harus identik');
  assert.equal(parts[T.channels][0].channel_group, 'MARKETPLACE');
  assert.equal(parts[T.licenses][0].extra.created_at, 'not-a-date', 'nilai non-standar disimpan di extra');
  console.log('✓ round-trip pemetaan tabel');
}

// ---------------------------------------------------------------------------
// 1. Migrasi data localStorage lama + hidrasi dari server
// ---------------------------------------------------------------------------
const srv = makeServer();
login({ id: 'admin@inviline.local', password: 'inviline-foundry', role: 'admin' });
storage.initIfNeeded();
const local = storage.create('fonts', {
  id: 'font_local',
  tracking_code: 'INV-001',
  name: 'Lokal Lama',
  category: 'Sans',
  mood_tags: [],
  stage_status: 'DRAFT',
  schedule: { target_launch_date: null, qc_pass_date: null, update_date: null },
  styles: [
    { id: 'sty_a', name: 'Regular', weight: 400, italic: false },
    { id: 'sty_b', name: 'Bold', weight: 700, italic: false },
  ],
  channels: [{ id: 'ch_1', name: 'Gumroad', group: 'MARKETPLACE', status: 'NOT_STARTED' }],
  ledger: { royalties: [{ id: 'roy_1', period: '2026-01', channel: 'CM', amount: 10 }], licenses: [] },
});
storage.create('handover_notes', { id: 'note_1', type: 'NOTE', author: 'A', body: 'halo', resolved: false, font_id: null, system: null });
storage.setPref('trend_radar', [{ id: 'tr_1', name: 'Retro' }]);
storage.setPref('lang', 'en'); // preferensi pribadi — tidak boleh dikirim
srv.write(T.fonts, { id: 'font_srv', name: 'Dari Server', tracking_code: 'INV-002', created_at: '2026-01-01T00:00:00+00:00', updated_at: '2026-01-01T00:00:00+00:00' });

startRealtime({ client: srv.client });
await until(() => getRealtimeStatus().state === 'LIVE' && getRealtimeStatus().pending === 0 && srv.db.get(T.fonts).has('font_local'), 'hidrasi + migrasi');
assert.equal(srv.db.get(T.styles).size, 2, 'style ikut termigrasi');
assert.equal(srv.db.get(T.royalties).size, 1, 'royalti ikut termigrasi (admin)');
assert.ok(srv.db.get(T.handover_notes ?? T.notes).has('note_1'), 'catatan termigrasi');
assert.ok(srv.db.get(T.settings).has('trend_radar'), 'trend radar termigrasi');
assert.ok(!srv.db.get(T.settings).has('lang'), 'preferensi pribadi tidak dikirim');
assert.ok(srv.db.get(T.settings).has('__migration'), 'penanda migrasi ditulis');
assert.ok(storage.get('fonts', 'font_srv'), 'font dari server masuk ke cache lokal');
assert.equal(storage.get('fonts', 'font_srv').styles.length, 0);
assert.equal(getRealtimeStatus().migration, 'DONE');
console.log('✓ migrasi satu kali localStorage → database + hidrasi');

// ---------------------------------------------------------------------------
// 2. Auto-save dengan debounce: banyak ketikan → satu tulisan
// ---------------------------------------------------------------------------
await sleep(3000); // biarkan record "dingin"
let writes0 = srv.writes;
for (const ch of 'Lokal Baru') storage.update('fonts', 'font_local', { name: storage.get('fonts', 'font_local').name + ch });
await until(() => srv.db.get(T.fonts).get('font_local').name.endsWith('Lokal Baru') && getRealtimeStatus().pending === 0, 'auto-save debounce');
assert.ok(srv.writes - writes0 <= 2, `debounce: ${srv.writes - writes0} tulisan untuk 10 ketikan`);
console.log(`✓ auto-save (10 ketikan → ${srv.writes - writes0} tulisan)`);

// Hapus style lokal → baris style di server terhapus; perubahan anak saja tidak menulis ulang baris lain.
writes0 = srv.writes;
storage.update('fonts', 'font_local', { styles: storage.get('fonts', 'font_local').styles.filter((s) => s.id !== 'sty_b') });
await until(() => srv.db.get(T.styles).size === 1 && getRealtimeStatus().pending === 0, 'hapus style');
console.log('✓ hapus style → DELETE baris foundry_font_styles');

// ---------------------------------------------------------------------------
// 3. Perubahan dari perangkat lain (INSERT / UPDATE / DELETE) + echo diabaikan
// ---------------------------------------------------------------------------
await sleep(3000);
srv.write(T.notes, { id: 'note_2', note_type: 'QC_ALERT', author: 'B', body: 'dari HP', resolved: false, created_at: '2026-02-01T00:00:00+00:00' });
srv.write(T.fonts, { ...srv.db.get(T.fonts).get('font_srv'), name: 'Diubah di HP' });
srv.write(T.styles, { font_id: 'font_srv', id: 'sty_x', position: 0, name: 'Italic', italic: true });
srv.remove(T.notes, { id: 'note_1' });
await until(
  () => storage.get('handover_notes', 'note_2')?.type === 'QC_ALERT' && storage.get('fonts', 'font_srv')?.name === 'Diubah di HP' && storage.get('fonts', 'font_srv').styles.length === 1 && !storage.get('handover_notes', 'note_1'),
  'event realtime diterapkan',
);
assert.equal(getRealtimeStatus().pending, 0, 'event remote tidak boleh memicu tulisan balik');
console.log('✓ INSERT/UPDATE/DELETE dari perangkat lain diterapkan tanpa reload (tanpa echo balik)');

// ---------------------------------------------------------------------------
// 4. Record yang sedang diedit tidak ditimpa; merge 3 arah per field
// ---------------------------------------------------------------------------
await sleep(3000);
storage.update('fonts', 'font_srv', { description: 'sedang diketik' });
srv.write(T.fonts, { ...srv.db.get(T.fonts).get('font_srv'), designer: 'Desainer HP', description: 'versi HP' });
await sleep(400);
assert.equal(storage.get('fonts', 'font_srv').description, 'sedang diketik', 'field yang sedang diketik tidak ditimpa');
await until(() => storage.get('fonts', 'font_srv').designer === 'Desainer HP', 'update remote diterapkan setelah record dingin', 8000);
assert.equal(storage.get('fonts', 'font_srv').description, 'sedang diketik', 'perubahan lokal menang untuk field yang diedit');
await until(() => getRealtimeStatus().pending === 0 && srv.db.get(T.fonts).get('font_srv').description === 'sedang diketik' && srv.db.get(T.fonts).get('font_srv').designer === 'Desainer HP', 'hasil merge tersimpan');
console.log('✓ penjaga ketik + merge 3 arah (field lokal & remote sama-sama dipertahankan)');

// ---------------------------------------------------------------------------
// 5. Offline → jurnal → kirim ulang saat online
// ---------------------------------------------------------------------------
srv.offline = true;
storage.update('handover_notes', 'note_2', { resolved: true });
await until(() => getRealtimeStatus().state === 'OFFLINE', 'status offline');
assert.ok(getRealtimeStatus().pending >= 1);
srv.offline = false;
await until(() => srv.db.get(T.notes).get('note_2').resolved === true && getRealtimeStatus().pending === 0, 'retry setelah online', 15000);
console.log('✓ offline: perubahan disimpan di jurnal lalu terkirim saat online');

// ---------------------------------------------------------------------------
// 5b. Kanal realtime putus → event terlewat → tersambung lagi → resync otomatis
// ---------------------------------------------------------------------------
srv.dropChannels(true);
await until(() => getRealtimeStatus().state === 'OFFLINE', 'kanal putus');
srv.write(T.notes, { id: 'note_missed', note_type: 'NOTE', author: 'C', body: 'terlewat', resolved: false, created_at: '2026-03-01T00:00:00+00:00' });
srv.remove(T.notes, { id: 'note_2' });
await sleep(200);
assert.equal(storage.get('handover_notes', 'note_missed'), null, 'event saat putus memang tidak diterima');
srv.dropChannels(false);
await until(() => storage.get('handover_notes', 'note_missed') && !storage.get('handover_notes', 'note_2') && getRealtimeStatus().state === 'LIVE', 'resync setelah tersambung');
console.log('✓ kanal putus-sambung: perubahan yang terlewat diambil lewat resync');

// ---------------------------------------------------------------------------
// 5c. Backup JSON tetap kompatibel: export → import (ganti) → database ikut sama
// ---------------------------------------------------------------------------
await sleep(3000);
const backup = storage.exportBackup();
for (let i = 0; i < 25; i++) storage.create('handover_notes', { id: `bulk_${i}`, type: 'NOTE', author: 'X', body: `n${i}`, resolved: false });
await until(() => srv.db.get(T.notes).size >= 26 && getRealtimeStatus().pending === 0, 'catatan massal tersimpan');
const before = srv.writes;
storage.importBackup(JSON.stringify(backup), { mode: 'replace' });
await until(() => ![...srv.db.get(T.notes).keys()].some((k) => k.startsWith('bulk_')) && getRealtimeStatus().pending === 0, 'import backup tersinkron');
assert.deepEqual([...srv.db.get(T.notes).keys()].sort(), backup.data.handover_notes.map((n) => n.id).sort(), 'isi database = isi backup');
assert.ok(srv.writes - before <= 2, 'tidak ada upsert berulang untuk record yang tidak berubah');
console.log('✓ import backup JSON (ganti) → database sama dengan backup (hapus massal dalam batch)');

// ---------------------------------------------------------------------------
// 6. Peran Tim: ledger tidak dibaca/ditulis; RLS menolak → record lokal dikembalikan
// ---------------------------------------------------------------------------
await flushNow();
stopRealtime();
srv.role = 'team';
login({ id: 'team@inviline.local', password: 'inviline-team', role: 'team' });
startRealtime({ client: srv.client });
await until(() => getRealtimeStatus().state === 'LIVE' && getRealtimeStatus().role === 'team', 'boot tim');
await sleep(3000);
storage.update('fonts', 'font_local', { description: 'edit tim' });
await until(() => srv.db.get(T.fonts).get('font_local').description === 'edit tim' && getRealtimeStatus().pending === 0, 'tulisan tim');
assert.equal(srv.db.get(T.royalties).size, 1, 'ledger tidak tersentuh oleh tim');
assert.equal(storage.get('fonts', 'font_local').ledger, undefined, 'tim tidak menerima data ledger');
storage.setPref('cannibal_reviews', { a: 'OK' });
await until(() => srv.db.get(T.settings).has('cannibal_reviews') && getRealtimeStatus().pending === 0, 'pengaturan bersama tim');
console.log('✓ peran Tim: ledger tidak dibaca/ditulis, pengaturan bersama tetap tersinkron');

// Tim menghapus font yang punya ledger → RLS menolak → record dipulihkan dari server.
storage.remove('fonts', 'font_local');
assert.equal(storage.get('fonts', 'font_local'), null);
await until(() => storage.get('fonts', 'font_local') && getRealtimeStatus().lastError === 'POLICY' && getRealtimeStatus().pending === 0, 'hapus ditolak & dipulihkan');
assert.ok(srv.db.get(T.fonts).has('font_local'), 'font tetap ada di server');
console.log('✓ RLS menolak hapus font ber-ledger oleh Tim → record lokal dipulihkan');

stopRealtime();
assert.ok(CLIENT_ID.startsWith('c_'));
console.log('\nRealtime OK — semua skenario lolos.');
process.exit(0);
