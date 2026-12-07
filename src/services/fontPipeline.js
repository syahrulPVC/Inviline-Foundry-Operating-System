/**
 * fontPipeline — alur "Upload & X-Ray": job → X-Ray → release log →
 * update katalog → alert QC → marketing kit. Semua lewat storageService,
 * sehingga di fase 2 langkah yang sama bisa dijalankan worker server.
 */
import storage, { nextTrackingCode } from './storageService.js';
import { fontBinaryStore } from './fontBinaryStore.js';
import { xrayBuffer } from './xrayClient.js';
import { attachRuntime } from './fontRuntime.js';
import { buildTechFacts, cleanVersion } from '../utils/techFacts.js';

export const ACCEPTED_EXT = ['.otf', '.ttf', '.woff2'];

function guessCategory(summary) {
  const name = `${summary.metadata.family ?? ''} ${summary.metadata.subfamily ?? ''}`.toLowerCase();
  if (/script|brush|hand|signature/.test(name)) return 'Script';
  if (/grunge|rough|distress|grit/.test(name)) return 'Grunge';
  if (/display|poster|headline/.test(name)) return 'Display';
  return 'Sans';
}

function nextStage(current, status) {
  if (status === 'FAIL') return 'NEEDS_FIX';
  if (!current || current === 'DRAFT' || current === 'NEEDS_FIX') return 'QC_PASSED';
  return current; // READY_FOR_MARKETING / PUBLISHED tidak diturunkan otomatis
}

/**
 * @param {File} file
 * @param {{ targetFontId?: string|null, author?: string }} opts
 * @returns {Promise<{ font: object, release: object, summary: object }>}
 */
export async function uploadAndXray(file, { targetFontId = null, author = 'QC Bot' } = {}) {
  const job = storage.create('jobs', {
    type: 'FONT_XRAY',
    status: 'QUEUED',
    font_id: targetFontId,
    input: { file_name: file.name, file_size: file.size },
    result_ref: null,
    error: null,
    started_at: null,
    finished_at: null,
  });
  storage.update('jobs', job.id, { status: 'RUNNING', started_at: new Date().toISOString() });

  try {
    const buffer = await file.arrayBuffer();
    const report = await xrayBuffer(buffer, file.name);
    const { summary } = report;
    const md = summary.metadata;

    // 1. Tentukan record font: target eksplisit → cocokkan family → buat baru.
    let font = targetFontId ? storage.get('fonts', targetFontId) : null;
    if (!font && md.family) {
      const fam = md.family.toLowerCase();
      font = storage.list('fonts').find((f) => (f.family_name ?? '').toLowerCase() === fam || f.name.toLowerCase() === fam) ?? null;
    }
    if (!font) {
      font = storage.create('fonts', {
        tracking_code: nextTrackingCode(),
        name: md.family ?? file.name.replace(/\.[^.]+$/, ''),
        family_name: md.family,
        category: guessCategory(summary),
        mood_tags: [],
        stage_status: 'DRAFT',
        designer: md.designer ?? '',
        current_version: null,
        latest_release_id: null,
        has_binary: false,
        description: '',
      });
    }

    // 2. Release + X-Ray log
    const version = cleanVersion(md.version) ?? '0.000';
    const release = storage.create('font_releases_and_xray', {
      font_id: font.id,
      tracking_code: font.tracking_code,
      version,
      file_name: file.name,
      file_size: file.size,
      format: summary.file.format,
      xray_status: summary.status,
      xray_report: summary,
      released_at: null,
      source: 'UPLOAD',
      notes: `${summary.counts.errors} error · ${summary.counts.warnings} warning`,
    });

    // 3. Simpan biner + daftarkan runtime
    await fontBinaryStore.put(font.id, { buffer, fileName: file.name, format: summary.file.format });
    await attachRuntime(font.id, buffer, report, file.name);

    // 4. Update katalog
    font = storage.update('fonts', font.id, {
      family_name: md.family ?? font.family_name,
      current_version: version,
      latest_release_id: release.id,
      has_binary: true,
      stage_status: nextStage(font.stage_status, summary.status),
    });

    // 5. Alert QC bila FAIL
    if (summary.status === 'FAIL') {
      const errors = summary.notes.filter((n) => n.level === 'error');
      storage.create('handover_notes', {
        font_id: font.id,
        type: 'QC_ALERT',
        author,
        body: `${font.tracking_code} ${font.name} v${version} GAGAL X-Ray:\n${errors.map((e) => `• ${e.message}`).join('\n')}`,
        resolved: false,
        related_job_id: job.id,
      });
    }

    // 6. Marketing kit (upsert per font)
    const tech_facts = buildTechFacts(summary, font);
    const kit = storage.list('marketing_kits', (k) => k.font_id === font.id)[0];
    if (kit) storage.update('marketing_kits', kit.id, { release_id: release.id, tech_facts });
    else storage.create('marketing_kits', { font_id: font.id, release_id: release.id, tech_facts, copy_drafts: [], status: 'DRAFT' });

    storage.update('jobs', job.id, { status: 'DONE', font_id: font.id, result_ref: release.id, finished_at: new Date().toISOString() });
    return { font, release, summary };
  } catch (e) {
    storage.update('jobs', job.id, { status: 'FAILED', error: e.message, finished_at: new Date().toISOString() });
    throw e;
  }
}
