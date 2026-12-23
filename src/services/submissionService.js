/**
 * Submission Service — guidelines, setoran designer & review (Supabase, RLS).
 *
 * Upload hanya ke `submissions/{designer_id}/{submission_id}/v{n}/`. Modul ini tidak pernah menulis
 * ke `fonts/` atau `quarantine-hold/` dan tidak mempromosikan setoran menjadi font: file font final
 * (termasuk revisinya) tetap masuk lewat Inspector.
 */
import { getSession } from './authService.js';
import { canReview } from './accessPolicy.js';
import { getSupabase, isSupabaseConfigured, supabaseConfig } from '../lib/supabase.js';
import { extOf, planUploads, submissionError as fail, submissionPrefix } from './sketchDefs.js';

const CONCURRENCY = 6;
const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain', '.ai': 'application/postscript' };
const DESIGNER_EDITABLE = ['draft', 'needs_revision', 'pending_approval'];
/** Keputusan → status setoran (override_tier tidak mengubah status). */
const STATUS_OF = { approve: 'approved', request_revision: 'needs_revision', hold: 'hold_internal' };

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
  return unwrap(await client.from('font_guidelines_rules').select('category,tier,min_glyphs,required_sets,recommended_sets,preview_spec,is_default_target').order('category').order('min_glyphs'));
}

/** `mine` → hanya milik designer aktif; selain itu semua yang diizinkan RLS (Lead/Admin). */
export async function listSubmissions({ mine = false } = {}) {
  const { client, session } = await connect();
  let q = client.from('designer_submissions').select('*, submission_reviews(id,decision,override_tier,missing_items,notes,created_at)').order('updated_at', { ascending: false }).limit(500);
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
    detected_tier: report.detected_tier,
    detected_glyph_count: report.glyphs,
    empty_artboard_count: report.empty,
    version_no: version,
    status: 'pending_approval',
    flags: report.flags,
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
 * dan override otomatis hilang saat designer mengirim versi baru.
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
      ? { detector_report: { ...fresh.detector_report, override: { tier: overrideTier, at: new Date().toISOString() } } }
      : { status: STATUS_OF[decision] };
  const rows = unwrap(await client.from('designer_submissions').update(patch).eq('id', submission.id).eq('version_no', submission.version_no).eq('status', submission.status).select('id'));
  if (!rows.length) throw fail('CONFLICT');
}

/** File satu versi setoran (sumber + artboard) untuk diunduh reviewer. */
export async function listSubmissionFiles(submission) {
  const { client } = await connect();
  const bucket = client.storage.from(supabaseConfig.bucket);
  const root = submission.storage_prefix.replace(/\/$/, '');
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

export async function downloadSubmissionFile(path) {
  const { client } = await connect();
  const { data, error } = await client.storage.from(supabaseConfig.bucket).download(path);
  if (error) throw mapError(error);
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = path.split('/').pop();
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
