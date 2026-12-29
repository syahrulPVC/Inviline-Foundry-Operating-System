/**
 * Submission Service — guidelines, setoran designer & review (Supabase, RLS).
 *
 * Upload hanya ke `submissions/{designer_id}/{submission_id}/v{n}/`. Modul ini tidak pernah menulis
 * ke `fonts/` atau `quarantine-hold/` dan tidak mempromosikan setoran menjadi font: file font final
 * (termasuk revisinya) tetap masuk lewat Inspector.
 */
import { getSession } from './authService.js';
import { canReview } from './accessPolicy.js';
import { RULES_PREF } from './releaseGate.js';
import storage from './storageService.js';
import { getSupabase, isSupabaseConfigured, supabaseConfig } from '../lib/supabase.js';
import { checkDemo } from './demoStandard.js';
import { canEditSubmission, DESIGNER_EDITABLE, extOf, planUploads, submissionError as fail, submissionPrefix, TIERS } from './sketchDefs.js';

const CONCURRENCY = 6;
const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain', '.ai': 'application/postscript' };
/** Keputusan → status setoran (override_tier tidak mengubah status). */
const STATUS_OF = { approve: 'approved', request_revision: 'needs_revision', hold: 'hold_internal', reopen: 'pending_approval' };

async function connect() {
  if (!isSupabaseConfigured()) throw fail('NOT_CONFIGURED');
  const client = await getSupabase();
  if (!client) throw fail('NETWORK');
  const session = getSession();
  if (!session?.userId) throw fail('NO_SESSION');
  return { client, session };
}

function mapError(error) {
  const msg = String(error?.message ?? '').toLowerCase();
  const status = String(error?.statusCode ?? error?.status ?? '');
  if (error?.code === '42501' || status === '403' || status === '401' || /row-level security|permission denied/.test(msg)) return fail('POLICY', undefined, error);
  if (/fetch|network|timeout/.test(msg)) return fail('NETWORK', undefined, error);
  return fail('UNKNOWN', undefined, error);
}
const unwrap = ({ data, error }) => {
  if (error) throw mapError(error);
  return data;
};

export async function listGuidelines() {
  const { client } = await connect();
  const rules = unwrap(await client.from('font_guidelines_rules').select('id,category,tier,min_glyphs,required_sets,recommended_sets,preview_spec,is_default_target').order('category').order('min_glyphs'));
  // Salinan lokal untuk gerbang rilis, yang menilai tier tanpa menunggu jaringan.
  if (JSON.stringify(storage.getPref(RULES_PREF, null)) !== JSON.stringify(rules)) storage.setPref(RULES_PREF, rules);
  return rules;
}

/**
 * Ubah satu aturan (Lead/Admin). Batas glyph harus naik dari Lite ke Extended karena tier dinilai berurutan.
 * Setoran lama tidak dinilai ulang otomatis; pakai "Deteksi ulang".
 */
export async function updateGuideline(rule, patch, rules) {
  const { client, session } = await connect();
  if (!canReview(session.foundryRole)) throw fail('POLICY');
  const mins = TIERS.map((x) => (x === rule.tier ? patch.min_glyphs : rules.find((r) => r.category === rule.category && r.tier === x)?.min_glyphs)).filter((n) => n != null);
  if (mins.some((n, i) => !Number.isInteger(n) || n < 1 || (i && n <= mins[i - 1]))) throw fail('RULE_ORDER');
  if (patch.preview_spec?.demo) checkDemo(patch.preview_spec.demo, patch.min_glyphs);
  const table = () => client.from('font_guidelines_rules');
  const at = new Date().toISOString();
  if (!unwrap(await table().update({ ...patch, updated_at: at }).eq('id', rule.id).select('id')).length) throw fail('POLICY');
  if (patch.is_default_target && !rule.is_default_target) unwrap(await table().update({ is_default_target: false, updated_at: at }).eq('category', rule.category).eq('is_default_target', true).neq('id', rule.id).select('id'));
}

/** `mine` → hanya milik designer aktif; selain itu semua yang diizinkan RLS (Lead/Admin). */
export async function listSubmissions({ mine = false } = {}) {
  const { client, session } = await connect();
  let q = client.from('designer_submissions').select('*, submission_reviews(id,reviewer_id,decision,override_tier,missing_items,notes,created_at)').order('updated_at', { ascending: false }).limit(500);
  if (mine) q = q.eq('designer_id', session.userId);
  return unwrap(await q).map((s) => ({ ...s, submission_reviews: [...(s.submission_reviews ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)) }));
}

async function uploadAll(client, plan, onProgress) {
  const bucket = client.storage.from(supabaseConfig.bucket);
  const queue = [...plan];
  let done = 0;
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      // upsert: percobaan ulang versi yang sama setelah koneksi putus tidak boleh gagal "sudah ada".
      const { error } = await bucket.upload(item.path, item.file, { upsert: true, contentType: MIME[extOf(item.file.name)] });
      if (error) {
        queue.length = 0;
        throw mapError(error);
      }
      onProgress?.((done += 1), plan.length);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}

/** Kolom hasil mesin untuk satu versi. */
const machineFields = (report) => ({ detected_tier: report.detected_tier, detected_glyph_count: report.glyphs, empty_artboard_count: report.empty, flags: report.flags });

const newCode = () => `SUB-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

/**
 * Upload file lalu simpan snapshot deteksi. Baris DB ditulis SETELAH semua file terunggah.
 * Setoran `BELOW_MIN` tidak diblokir: sama seperti lainnya, masuk antrean `pending_approval`.
 * @param {{ id: string, previous?: object, meta: {font_name, category, target_tier}, files: object, report: object }} input
 *   id = uuid tetap selama satu form agar percobaan ulang memakai folder yang sama
 */
export async function submitSketch({ id, previous = null, meta, files, report, onProgress }) {
  const { client, session } = await connect();
  if (previous && !DESIGNER_EDITABLE.includes(previous.status)) throw fail('CONFLICT');
  const version = previous ? previous.version_no + 1 : 1;
  const prefix = submissionPrefix(session.userId, previous?.id ?? id, version);
  const plan = planUploads(prefix, files);
  await uploadAll(client, plan, onProgress);

  const history = previous
    ? [...(previous.detector_report?.history ?? []), { version_no: previous.version_no, detected_tier: previous.detected_tier, glyphs: previous.detected_glyph_count, flags: previous.flags, storage_prefix: previous.storage_prefix }]
    : [];
  const row = {
    ...meta,
    ...machineFields(report),
    version_no: version,
    status: 'pending_approval',
    detector_report: { ...report, source_files: plan.filter((p) => !p.path.startsWith(`${prefix}artboards/`)).map((p) => p.path), history },
    storage_prefix: prefix,
  };
  const table = client.from('designer_submissions');
  if (!previous) return unwrap(await table.insert({ id, submission_code: newCode(), designer_id: session.userId, ...row }).select().single());
  const rows = unwrap(await table.update(row).eq('id', previous.id).eq('version_no', previous.version_no).in('status', DESIGNER_EDITABLE).select());
  if (!rows.length) throw fail('CONFLICT');
  return rows[0];
}

/**
 * Keputusan Lead/Admin. Jejak audit (`submission_reviews`) ditulis lebih dulu, lalu status setoran.
 * Override tier disimpan di `detector_report.override`; hasil mesin (`detected_tier`) tidak ditimpa
 * dan override otomatis hilang saat designer mengirim versi baru. `overrideTier` null = batalkan override.
 */
export async function reviewSubmission(submission, { decision, notes = '', overrideTier = null }) {
  const { client, session } = await connect();
  if (!canReview(session.foundryRole)) throw fail('POLICY');
  const table = client.from('designer_submissions');
  const fresh = unwrap(await table.select('version_no,status,detector_report').eq('id', submission.id).maybeSingle());
  if (!fresh || fresh.version_no !== submission.version_no || fresh.status !== submission.status) throw fail('CONFLICT');
  const missing = (submission.detector_report?.sets ?? []).filter((s) => ['MISSING', 'PARTIAL'].includes(s.status)).map((s) => s.id);
  const { error } = await client.from('submission_reviews').insert({
    submission_id: submission.id,
    reviewer_id: session.userId,
    decision,
    override_tier: decision === 'override_tier' ? overrideTier : null,
    missing_items: missing,
    notes: notes.trim() || null,
  });
  if (error) throw mapError(error);
  const patch =
    decision === 'override_tier'
      ? { detector_report: { ...fresh.detector_report, override: overrideTier ? { tier: overrideTier, at: new Date().toISOString() } : null } }
      : { status: STATUS_OF[decision] };
  const rows = unwrap(await client.from('designer_submissions').update(patch).eq('id', submission.id).eq('version_no', submission.version_no).eq('status', submission.status).select('id'));
  if (!rows.length) throw fail('CONFLICT');
}

/** Koreksi catatan review; server hanya mengizinkan penulisnya. */
export async function updateReviewNotes(review, notes) {
  const { client } = await connect();
  if (!unwrap(await client.from('submission_reviews').update({ notes: notes.trim() || null }).eq('id', review.id).select('id')).length) throw fail('POLICY');
}

/** File satu versi setoran (sumber + artboard). */
async function filesUnder(client, prefix) {
  const bucket = client.storage.from(supabaseConfig.bucket);
  const root = prefix.replace(/\/$/, '');
  const list = async (folder) => {
    const out = [];
    for (;;) {
      const page = unwrap(await bucket.list(folder, { limit: 1000, offset: out.length, sortBy: { column: 'name', order: 'asc' } }));
      out.push(...page);
      if (page.length < 1000) return out.filter((f) => f.id).map((f) => ({ name: f.name, path: `${folder}/${f.name}`, size: f.metadata?.size ?? null }));
    }
  };
  return (await Promise.all([list(root), list(`${root}/artboards`)])).flat();
}
export async function listSubmissionFiles(submission) {
  const { client } = await connect();
  return filesUnder(client, submission.storage_prefix);
}

/** Simpan perubahan bila setoran belum berubah sejak dimuat. */
async function patchSubmission(client, s, patch) {
  if (!unwrap(await client.from('designer_submissions').update(patch).eq('id', s.id).eq('version_no', s.version_no).eq('status', s.status).select('id')).length) throw fail('CONFLICT');
}

/**
 * Ubah nama / kategori / target tier. Kategori & tier menentukan aturan penilaian, jadi bila salah satunya
 * berubah (atau `redetect`) file yang tersimpan dideteksi ulang. Versi & status tidak berubah.
 */
export async function editSubmission(submission, meta, { redetect = false, onProgress } = {}) {
  const { client, session } = await connect();
  const lead = canReview(session.foundryRole);
  if (!canEditSubmission(submission.status, lead) || (!lead && submission.designer_id !== session.userId)) throw fail('CONFLICT');
  const patch = { ...meta };
  if (redetect || meta.category !== submission.category || meta.target_tier !== submission.target_tier) {
    const stored = await filesUnder(client, submission.storage_prefix);
    // Nama artboard disederhanakan saat diunggah (É.svg → E.svg), jadi set karakternya tidak bisa dinilai ulang.
    if (stored.filter((f) => f.path.includes('/artboards/')).length > 1) throw fail('REDETECT_NAMES');
    if (!stored.length) throw fail('NO_ARTBOARDS');
    const bucket = client.storage.from(supabaseConfig.bucket);
    const files = await Promise.all(stored.map(async (f) => new File([unwrap(await bucket.download(f.path))], f.path.includes('/artboards/') ? f.name.replace(/^\d{4}-/, '') : f.name)));
    const { detectSketch } = await import('./sketchDetector.js');
    const { report } = await detectSketch(files, { rules: await listGuidelines(), category: meta.category, targetTier: meta.target_tier, onProgress });
    const { history, source_files, override = null } = submission.detector_report;
    Object.assign(patch, machineFields(report), { detector_report: { ...report, history, source_files, override } });
  }
  await patchSubmission(client, submission, patch);
}

/**
 * Hapus setoran beserta semua versi, file, dan riwayat review-nya. Baris dihapus dulu: server menolak
 * penghapusan file selama setorannya masih ada.
 * @returns {Promise<{ leftover: number }>} jumlah file yang gagal dihapus (setorannya sendiri sudah hilang)
 */
export async function deleteSubmission(submission) {
  const { client } = await connect();
  const versions = Array.from({ length: submission.version_no }, (_, i) => submissionPrefix(submission.designer_id, submission.id, i + 1));
  const paths = (await Promise.all(versions.map((v) => filesUnder(client, v)))).flat().map((f) => f.path);
  const rows = unwrap(await client.from('designer_submissions').delete().eq('id', submission.id).eq('version_no', submission.version_no).eq('status', submission.status).select('id'));
  if (!rows.length) throw fail('CONFLICT');
  let removed = 0;
  for (let i = 0; i < paths.length; i += 500) {
    const { data } = await client.storage.from(supabaseConfig.bucket).remove(paths.slice(i, i + 500));
    removed += data?.length ?? 0;
  }
  return { leftover: paths.length - removed };
}

const isAi = (path) => extOf(path) === '.ai';
/** Path file .ai versi terakhir; null bila designer hanya mengirim SVG/PNG. */
export const aiPathOf = (submission) => (submission.detector_report?.source_files ?? []).find(isAi) ?? null;

/** Unduh .ai satu versi untuk tim convert, dengan nama font + versi + kode setoran agar tidak tertukar. */
export async function downloadAi(submission, version = submission.version_no) {
  let path = version === submission.version_no ? aiPathOf(submission) : null;
  if (!path) {
    const { client } = await connect();
    path = (await filesUnder(client, submissionPrefix(submission.designer_id, submission.id, version))).map((f) => f.path).find(isAi);
  }
  if (!path) throw fail('NO_AI');
  const font = submission.font_name.replace(/[\s\\/:*?"<>|\p{Cc}]+/gu, ' ').trim();
  await downloadSubmissionFile(path, `${font} v${version} ${submission.submission_code}.ai`);
}

export async function downloadSubmissionFile(path, name = path.split('/').pop()) {
  const { client } = await connect();
  const { data, error } = await client.storage.from(supabaseConfig.bucket).download(path);
  if (error) throw mapError(error);
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
