// Pemeriksaan peran & keamanan Inviline Foundry OS:
//  1. Matriks peran aplikasi (accessPolicy, canStorage) tetap sesuai aturan Admin vs Tim.
//  2. Cermin RLS di klien (canDb) cocok dengan supabase/realtime-schema.sql: setiap tabel data
//     punya RLS + policy 4 operasi + publikasi realtime + trigger; ledger khusus admin;
//     foundry_config tertutup untuk klien; tidak ada policy terbuka (using true).
//  3. Policy bucket Storage: hapus khusus admin, tim tidak menulis backups/ & workspace/.
//  4. Kunci rahasia: deteksi service_role/sb_secret, dan tidak ada kunci/JWT ter-commit.
//  5. Preferensi pribadi tidak pernah disinkronkan sebagai data workspace.
import { fileURLToPath } from 'node:url';
import { canEditSubmission } from '../src/services/sketchDefs.js';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { canDo, canAccessRoute, canReview, appRoleOf, ADMIN_ACTIONS, DESIGNER_MODULES } from '../src/services/accessPolicy.js';
import { canStorage } from '../src/lib/foundryStorage.js';
import { isSecretKey } from '../src/lib/supabase.js';
import { ALL_DB_TABLES, ADMIN_ONLY_TABLES, CONFIG_TABLE, DB_TABLES, SHARED_PREF_KEYS, MIGRATION_KEY, canDb } from '../src/lib/realtimeDefs.js';
import { TABLE_SPECS } from '../src/lib/realtimeSchema.js';

const root = fileURLToPath(new URL('../', import.meta.url));
let bad = 0;
const check = (ok, msg) => {
  if (!ok) {
    console.error(`✗ ${msg}`);
    bad += 1;
  }
};

// ---------------------------------------------------------------------------
// 1. Matriks peran aplikasi
// ---------------------------------------------------------------------------
for (const a of ADMIN_ACTIONS) {
  check(canDo('admin', a), `admin harus boleh ${a}`);
  check(!canDo('team', a), `tim TIDAK boleh ${a}`);
  check(!canDo(null, a), `tanpa sesi TIDAK boleh ${a}`);
}
check(!canAccessRoute('team', { mod: 'ledger' }), 'tim tidak boleh membuka Ledger');
check(!canAccessRoute('team', { mod: 'system', view: 'backup' }), 'tim tidak boleh membuka Backup & Data');
check(canAccessRoute('team', { mod: 'system', view: 'settings' }), 'tim boleh membuka Pengaturan (status Storage & Sync)');
check(canAccessRoute('team', { mod: 'catalog' }), 'tim boleh membuka Katalog');

check(canStorage('team', 'upload', 'fonts/a/b'), 'tim boleh upload font');
check(canStorage('team', 'upload', 'releases/a'), 'tim boleh upload aset rilis');
check(!canStorage('team', 'overwrite', 'releases/a'), 'tim tidak boleh menimpa arsip rilis');
check(!canStorage('team', 'upload', 'backups'), 'tim tidak boleh menulis backups/');
check(!canStorage('team', 'upload', 'workspace/state.json'), 'tim tidak boleh menulis workspace/');
for (const a of ['delete', 'pull_replace', 'backup_write']) check(!canStorage('team', a, 'fonts/x'), `tim tidak boleh ${a}`);
check(!canStorage(null, 'read', 'fonts'), 'tanpa sesi tidak boleh membaca storage');

// font_designer: hanya empat modul; tanpa data workspace, storage umum, CSV, maupun aksi admin.
const ALL_MODULES = [...readFileSync(`${root}src/App.jsx`, 'utf8').matchAll(/\{ id: '([a-z]+)', Component/g)].map((m) => m[1]);
check(ALL_MODULES.length >= 18, 'daftar modul terbaca dari App.jsx');
for (const mod of ALL_MODULES) check(canAccessRoute('font_designer', { mod }, 'font_designer') === DESIGNER_MODULES.includes(mod), `font_designer: akses rute ${mod}`);
for (const r of ['admin', 'team', 'font_designer']) check(canAccessRoute(r, { mod: 'reader' }), `${r} boleh membuka Pembaca Glyph`);
check(!canAccessRoute('font_designer', { mod: 'system', view: 'csv' }), 'font_designer tidak boleh membuka CSV');
for (const a of ADMIN_ACTIONS) check(!canDo('font_designer', a), `font_designer TIDAK boleh ${a}`);
for (const p of ['fonts/a/b', 'quarantine-hold/x', 'releases/a', 'backups']) for (const a of ['read', 'upload', 'overwrite', 'delete']) check(!canStorage('font_designer', a, p), `font_designer tidak boleh ${a} ${p}`);
for (const t of ALL_DB_TABLES) check(!canDb('font_designer', t, 'select'), `font_designer tidak membaca ${t}`);
for (const r of ['reviewer', 'creative_director', 'admin']) check(canAccessRoute('team', { mod: 'review' }, r), `${r} boleh membuka antrean review`);
for (const r of [null, 'font_designer']) check(!canAccessRoute('admin', { mod: 'review' }, r), 'review butuh peran Lead/Admin dari user_roles');
check(appRoleOf(undefined) === 'font_designer' && appRoleOf('superuser') === 'font_designer', 'peran kosong/tak dikenal → font_designer');
check(appRoleOf('admin') === 'admin' && appRoleOf('creative_director') === 'team' && appRoleOf('reviewer') === 'team', 'pemetaan user_roles → peran aplikasi');
// convert: hanya File AI (modul review), tanpa hak review, data workspace, storage umum, CSV, atau aksi admin.
check(appRoleOf('convert') === 'convert' && !canReview('convert'), 'convert bukan peran review');
for (const mod of ALL_MODULES) check(canAccessRoute('convert', { mod }, 'convert') === (mod === 'review'), `convert: akses rute ${mod}`);
for (const a of [...ADMIN_ACTIONS, 'apa pun']) check(!canDo('convert', a), `convert TIDAK boleh ${a}`);
for (const p of ['fonts/a/b', 'releases/a', 'backups']) for (const a of ['read', 'upload', 'overwrite', 'delete']) check(!canStorage('convert', a, p), `convert tidak boleh ${a} ${p}`);
for (const t of ALL_DB_TABLES) check(!canDb('convert', t, 'select'), `convert tidak membaca ${t}`);
const subSvc = readFileSync(`${root}src/services/submissionService.js`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
check(!/fonts\/|quarantine|foundry_fonts|promoted/.test(subSvc), 'setoran tidak menyentuh fonts/, quarantine-hold/, atau katalog');
const subSql = readFileSync(`${root}supabase/designer-submissions-grants.sql`, 'utf8').replace(/--[^\n]*/g, '');
check(!/grant [^;]*\bto [^;]*\banon\b/i.test(subSql), 'tabel setoran tidak dibuka untuk anon');
check(!/grant [^;]*(insert|update|delete)[^;]*user_roles/i.test(subSql), 'klien tidak menulis user_roles');
check(!/grant [^;]*(insert|delete)[^;]*font_guidelines_rules/i.test(subSql) && /update \([^)]*\) on table public\.font_guidelines_rules/.test(subSql) && !/update \([^)]*(category|tier)\b[^)]*\) on table public\.font_guidelines_rules/.test(subSql), 'guidelines: hanya isi aturan yang bisa diubah');
check(/insert, update \(notes\) on table public\.submission_reviews/.test(subSql) && !/grant [^;]*delete[^;]*submission_reviews/i.test(subSql), 'keputusan review tidak bisa diubah / dihapus');
check(/for delete to authenticated[\s\S]*?status <> 'promoted'/.test(subSql) && /not exists \(select 1 from public\.designer_submissions/.test(subSql), 'hapus setoran: bukan yang sudah jadi font; file menunggu barisnya terhapus');
for (const s of ['approved', 'hold_internal', 'promoted']) check(!canEditSubmission(s, false), `designer tidak mengubah setoran ${s}`);
check(canEditSubmission('approved', true) && !canEditSubmission('promoted', true), 'Lead mengubah semua kecuali promoted');

// ---------------------------------------------------------------------------
// 2. RLS database ⇄ canDb
// ---------------------------------------------------------------------------
const sql = readFileSync(`${root}supabase/realtime-schema.sql`, 'utf8');
const code = sql.replace(/--[^\n]*/g, ''); // tanpa komentar
const arrays = [...code.matchAll(/array\[([^\]]+)\]/g)].map((m) => [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]));
const arrayWith = (...must) => arrays.filter((a) => must.every((t) => a.includes(t)));

check(Object.keys(TABLE_SPECS).every((t) => ALL_DB_TABLES.includes(t)), 'setiap spesifikasi tabel ada di DB_TABLES');
for (const t of ALL_DB_TABLES) check(new RegExp(`create table if not exists public\\.${t}\\b`).test(code), `tabel ${t} dibuat di SQL`);

const allLoops = arrayWith(...ALL_DB_TABLES);
check(allLoops.length >= 3, 'loop RLS / trigger / publikasi mencakup SEMUA tabel data');
check(/alter table public\.%I enable row level security/.test(code), 'RLS diaktifkan untuk semua tabel data');
check(/alter publication supabase_realtime add table public\.%I/.test(code), 'semua tabel ditambahkan ke publikasi supabase_realtime');
check(new RegExp(`alter table public\\.${CONFIG_TABLE} enable row level security`).test(code), 'RLS aktif di foundry_config');
check(new RegExp(`revoke all on table public\\.${CONFIG_TABLE} from anon, authenticated`).test(code), 'foundry_config tertutup untuk anon/authenticated');
check(!new RegExp(`grant [^;]*on table public\\.${CONFIG_TABLE}`).test(code), 'tidak ada grant ke foundry_config');
check(!/using\s*\(\s*true\s*\)|with check\s*\(\s*true\s*\)/i.test(code), 'tidak ada policy terbuka (using true / with check true)');
check(!/\bto public\b/i.test(code), 'tidak ada policy/grant ke PUBLIC');
check(/security definer\s+set search_path = ''/.test(code), "fungsi security definer memakai search_path = ''");
check(/app_metadata' ->> 'role'/.test(code) && !/user_metadata/.test(code), 'peran dibaca dari app_metadata (bukan user_metadata yang bisa diubah user)');

// Tabel ledger: hanya di loop khusus admin, tidak di loop kerja tim.
const adminLoop = arrays.find((a) => a.length === ADMIN_ONLY_TABLES.length && ADMIN_ONLY_TABLES.every((t) => a.includes(t)));
check(Boolean(adminLoop), 'ada loop policy khusus admin untuk tabel ledger');
const teamLoop = arrays.find((a) => a.includes(DB_TABLES.styles) && a.includes(DB_TABLES.notes) && !a.includes(DB_TABLES.fonts));
check(Boolean(teamLoop), 'ada loop policy kerja Admin & Tim');
for (const t of ADMIN_ONLY_TABLES) check(teamLoop && !teamLoop.includes(t), `${t} tidak boleh ada di loop policy tim`);
const adminBlock = code.slice(code.indexOf(`array['${ADMIN_ONLY_TABLES[0]}'`));
check(/foundry_role\(\)\) = 'admin'\)\$f\$, t \|\| '_select'/.test(adminBlock), 'select ledger hanya admin');
check(/foundry_fonts_delete[\s\S]*?not public\.foundry_font_has_ledger\(id\)/.test(code), 'tim tidak bisa menghapus font yang punya ledger');
const settingsWrite = code.match(/foundry_workspace_settings_insert[\s\S]*?;/)?.[0] ?? '';
for (const k of SHARED_PREF_KEYS.filter((x) => x !== 'release_policy')) check(settingsWrite.includes(`'${k}'`), `tim boleh menulis pengaturan ${k}`);
// Harga & syarat rilis: bukan kunci tim, hanya Lead/Admin menurut user_roles.
const leadSql = readFileSync(`${root}supabase/designer-submissions-grants.sql`, 'utf8').replace(/--[^\n]*/g, '');
check(!settingsWrite.includes("'release_policy'"), 'release_policy bukan kunci tim');
for (const op of ['insert', 'update']) {
  const policy = leadSql.match(new RegExp(`create policy release_policy_lead_${op}[\\s\\S]*?;`))?.[0] ?? '';
  const rules = policy.match(/key = 'release_policy' and \(select public\.is_foundry_lead_or_admin\(\)\)/g) ?? [];
  check(rules.length === (op === 'insert' ? 1 : 2) && /to authenticated/.test(policy), `release_policy ${op} hanya Lead/Admin`);
}
check(!settingsWrite.includes(`'${MIGRATION_KEY}'`), 'penanda migrasi bukan kunci tim');

// canDb (cermin klien) konsisten dengan aturan di atas.
for (const t of ALL_DB_TABLES) {
  for (const op of ['select', 'insert', 'update', 'delete']) {
    check(canDb('admin', t, op), `canDb: admin ${op} ${t}`);
    check(!canDb(null, t, op), `canDb: tanpa peran ${op} ${t} ditolak`);
  }
  if (ADMIN_ONLY_TABLES.includes(t)) for (const op of ['select', 'insert', 'update', 'delete']) check(!canDb('team', t, op), `canDb: tim ${op} ${t} ditolak`);
}
check(canDb('team', DB_TABLES.settings, 'update', 'trend_radar') && !canDb('team', DB_TABLES.settings, 'update', MIGRATION_KEY), 'canDb: kunci pengaturan tim');
check(!canDb('team', DB_TABLES.settings, 'delete'), 'canDb: tim tidak menghapus pengaturan');

// ---------------------------------------------------------------------------
// 3. Storage policy
// ---------------------------------------------------------------------------
const st = readFileSync(`${root}supabase/storage-policies.sql`, 'utf8').replace(/--[^\n]*/g, '');
const delPolicy = st.match(/create policy "inviline delete"[\s\S]*?;/)?.[0] ?? '';
check(/foundry_role\(\)\) = 'admin'/.test(delPolicy) && !/'team'/.test(delPolicy), 'hapus file storage khusus admin');
const insPolicy = st.match(/create policy "inviline insert"[\s\S]*?;/)?.[0] ?? '';
const teamIns = insPolicy.slice(insPolicy.indexOf("= 'team'"));
check(teamIns && !/backups|workspace/.test(teamIns), 'tim tidak bisa menulis backups/ atau workspace/');
check(/public = false|false\)/.test(st), 'bucket dibuat privat');

// ---------------------------------------------------------------------------
// 4. Kunci rahasia
// ---------------------------------------------------------------------------
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
check(isSecretKey(`x.${b64({ role: 'service_role' })}.y`), 'JWT service_role terdeteksi & ditolak');
check(isSecretKey('sb_secret_abcdef123456'), 'kunci sb_secret_ terdeteksi & ditolak');
check(!isSecretKey(`x.${b64({ role: 'anon' })}.y`), 'anon key diterima');
check(!isSecretKey('sb_publishable_abc123'), 'publishable key diterima');

let tracked = [];
try {
  tracked = execSync('git ls-files', { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
} catch {
  /* bukan repo git */
}
check(!tracked.some((f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith('.env.example')), 'tidak ada file .env yang ter-commit');
const JWT_RE = /eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/;
const SECRET_RE = /sb_secret_[A-Za-z0-9_-]{12,}/;
// scripts/check-security.mjs sendiri berisi literal uji (mis. sb_secret_…) → dikecualikan.
for (const f of tracked.filter((x) => /\.(m?js|jsx|json|sql|md|example|html|ya?ml)$/.test(x) && !x.endsWith('package-lock.json') && x !== 'scripts/check-security.mjs')) {
  const text = readFileSync(`${root}${f}`, 'utf8');
  check(!JWT_RE.test(text), `${f}: berisi token JWT — jangan commit kunci`);
  check(!SECRET_RE.test(text), `${f}: berisi kunci sb_secret_`);
}
const env = readFileSync(`${root}.env.example`, 'utf8');
check(/^VITE_SUPABASE_ANON_KEY=\s*$/m.test(env), '.env.example tidak berisi anon key asli');
check(!/SERVICE_ROLE|SUPABASE_SECRET/i.test(env.replace(/#[^\n]*/g, '')), '.env.example tidak punya variabel service role');

// ---------------------------------------------------------------------------
// 4b. Kunci Anthropic hanya di server (/api/generate-copy)
// ---------------------------------------------------------------------------
const ANTHROPIC_KEY_RE = /sk-ant-[A-Za-z0-9_-]{16,}/;
for (const f of tracked.filter((x) => /\.(m?js|jsx|json|md|example|html|ya?ml)$/.test(x) && !x.endsWith('package-lock.json'))) {
  check(!ANTHROPIC_KEY_RE.test(readFileSync(`${root}${f}`, 'utf8')), `${f}: berisi kunci Anthropic sk-ant-`);
}
check(!/VITE_ANTHROPIC/i.test(env), '.env.example tidak mengekspos kunci Anthropic lewat VITE_*');
check(/^ANTHROPIC_API_KEY=\s*$/m.test(env), '.env.example mendokumentasikan ANTHROPIC_API_KEY (kosong)');
check(!/^VITE_\w*(PASSWORD|PASSWD|SECRET)/m.test(env), '.env.example tidak punya password dengan prefix VITE_');
for (const f of tracked.filter((x) => x.startsWith('src/') && /\.(m?js|jsx)$/.test(x))) {
  const text = readFileSync(`${root}${f}`, 'utf8');
  check(!/@anthropic-ai\/sdk|VITE_ANTHROPIC|(process\.env|import\.meta\.env)\??\.?\[?['"]?ANTHROPIC/.test(text), `${f}: kode browser tidak boleh memakai SDK/kunci Anthropic`);
  check(!/\bVITE_\w*(PASSWORD|PASSWD|SECRET)/.test(text), `${f}: password tidak boleh dibaca dari VITE_* (ikut ter-bundle)`);
}

// ---------------------------------------------------------------------------
// 5. Preferensi pribadi tetap lokal
// ---------------------------------------------------------------------------
for (const k of ['lang', 'sidebar_collapsed', 'holo_mode', 'author']) check(!SHARED_PREF_KEYS.includes(k), `preferensi pribadi ${k} tidak disinkronkan`);

if (bad) {
  console.error(`\n${bad} masalah keamanan/peran.`);
  process.exit(1);
}
console.log('Security OK — matriks peran aplikasi, RLS database & storage, dan pemeriksaan kunci lolos.');
