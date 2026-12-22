import { guessCategoryFromName } from '../data/categories.js';
/**
 * fontPipeline — alur "Upload & X-Ray": job → X-Ray → (family, style) →
 * release log → update katalog → alert QC → marketing kit. Semua lewat
 * storageService/catalogService, sehingga di fase 2 langkah yang sama bisa
 * dijalankan worker server. Aturan: .claude/skills/font-qc-audit/SKILL.md §6.
 */
import storage from './storageService.js';
import { fontBinaryStore } from './fontBinaryStore.js';
import { queueFontUpload } from '../lib/foundryStorage.js';
import { xrayBuffer } from './xrayClient.js';
import { attachRuntime } from './fontRuntime.js';
import { createFont, makeStyle, sortStyles, styleFieldsFromDetection, todayIso } from './catalogService.js';
import { buildTechFacts, cleanVersion } from '../utils/techFacts.js';

export const ACCEPTED_EXT = ['.otf', '.ttf', '.woff2'];

function guessCategory(summary) {
  return guessCategoryFromName(`${summary.metadata.family ?? ''} ${summary.metadata.subfamily ?? ''}`);
}

function nextStage(current, status, allStylesPass) {
  if (status === 'FAIL' || !allStylesPass) return 'NEEDS_FIX';
  if (!current || current === 'DRAFT' || current === 'NEEDS_FIX') return 'QC_PASSED';
  return current; // READY_FOR_MARKETING / PUBLISHED tidak diturunkan otomatis
}

function findFont(md, targetFontId) {
  if (targetFontId) return storage.get('fonts', targetFontId);
  if (!md.family) return null;
  const fam = md.family.toLowerCase();
  return storage.list('fonts').find((f) => (f.family_name ?? '').toLowerCase() === fam || f.name.toLowerCase() === fam) ?? null;
}

function findStyle(font, detected, md, targetStyleId) {
  if (targetStyleId) return font.styles.find((s) => s.id === targetStyleId) ?? null;
  if (md.postscript_name) {
    const byPs = font.styles.find((s) => s.postscript_name && s.postscript_name === md.postscript_name);
    if (byPs) return byPs;
  }
  const n = detected.name.toLowerCase();
  return font.styles.find((s) => s.name.toLowerCase() === n) ?? null;
}

/**
 * @param {File} file
 * @param {{ targetFontId?: string|null, targetStyleId?: string|null, author?: string }} opts
 * @returns {Promise<{ font, style, release, summary, created: { font: boolean, style: boolean } }>}
 */
export async function uploadAndXray(file, { targetFontId = null, targetStyleId = null, author = 'QC Bot' } = {}) {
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
    const detected = summary.style;

    // 1. Family: target eksplisit → cocokkan family → buat baru.
    let font = findFont(md, targetFontId);
    const createdFont = !font;
    if (!font) {
      font = createFont({
        name: md.family ?? file.name.replace(/\.[^.]+$/, ''),
        family_name: md.family,
        category: guessCategory(summary),
        designer: md.designer ?? '',
      });
    }

    // 2. Style di dalam family: target → PostScript name → nama style → baru.
    let style = findStyle(font, detected, md, targetStyleId);
    const createdStyle = !style;
    if (!style) style = makeStyle({ ...styleFieldsFromDetection(detected), source: 'AUTO' });
    const binaryKey = style.binary_key ?? `${font.id}:${style.id}`;

    // 3. Release + X-Ray log
    const version = cleanVersion(md.version) ?? '0.000';
    const autoFields = style.source === 'MANUAL' ? {} : styleFieldsFromDetection(detected);
    const styleName = autoFields.name ?? style.name;
    const release = storage.create('font_releases_and_xray', {
      font_id: font.id,
      tracking_code: font.tracking_code,
      style_id: style.id,
      style_name: styleName,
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

    // 4. Simpan biner + daftarkan runtime
    await fontBinaryStore.put(binaryKey, { buffer, fileName: file.name, format: summary.file.format, releaseId: release.id });
    // Salinan cloud (Supabase Storage) bila dikonfigurasi — non-blocking; lokal tetap sumber utama.
    queueFontUpload(font.id, style.id, buffer.slice(0), file.name);
    await attachRuntime(binaryKey, buffer, report, file.name);

    // 5. Update style (override MANUAL dipertahankan; hasil deteksi selalu disimpan)
    const nextStyle = {
      ...style,
      ...autoFields,
      detected,
      binary_key: binaryKey,
      file_name: file.name,
      format: summary.file.format,
      postscript_name: md.postscript_name,
      latest_release_id: release.id,
      xray_status: summary.status,
    };
    font = storage.get('fonts', font.id);
    const styles = sortStyles(createdStyle ? [...font.styles, nextStyle] : font.styles.map((s) => (s.id === style.id ? nextStyle : s)));
    const allStylesPass = styles.every((s) => !s.xray_status || s.xray_status === 'PASS');

    // 6. Update katalog & jadwal
    const schedule = { ...font.schedule };
    if (summary.status === 'PASS' && allStylesPass && !schedule.qc_pass_date) schedule.qc_pass_date = todayIso();
    font = storage.update('fonts', font.id, {
      family_name: md.family ?? font.family_name,
      current_version: version,
      latest_release_id: release.id,
      styles,
      has_binary: true,
      stage_status: nextStage(font.stage_status, summary.status, allStylesPass),
      schedule,
    });

    // 7. Alert QC bila FAIL (system = data terstruktur agar bisa diterjemahkan UI)
    if (summary.status === 'FAIL') {
      const errors = summary.notes.filter((n) => n.level === 'error');
      storage.create('handover_notes', {
        font_id: font.id,
        type: 'QC_ALERT',
        author,
        body: `${font.tracking_code} ${font.name} ${styleName} v${version} GAGAL X-Ray:\n${errors.map((e) => `• ${e.message}`).join('\n')}`,
        resolved: false,
        related_job_id: job.id,
        system: {
          kind: 'XRAY_FAIL',
          tracking_code: font.tracking_code,
          font_name: font.name,
          style_name: styleName,
          version,
          errors: errors.map(({ code, params, message }) => ({ code, params, message })),
        },
      });
    }

    // 8. Marketing kit (upsert per font)
    const tech_facts = buildTechFacts(summary, font);
    const kit = storage.list('marketing_kits', (k) => k.font_id === font.id)[0];
    if (kit) storage.update('marketing_kits', kit.id, { release_id: release.id, tech_facts });
    else storage.create('marketing_kits', { font_id: font.id, release_id: release.id, tech_facts, copy_drafts: [], status: 'DRAFT' });

    storage.update('jobs', job.id, { status: 'DONE', font_id: font.id, result_ref: release.id, finished_at: new Date().toISOString() });
    return { font, style: nextStyle, release, summary, created: { font: createdFont, style: createdStyle } };
  } catch (e) {
    storage.update('jobs', job.id, { status: 'FAILED', error: e.message, error_code: e.code ?? null, error_params: e.params ?? null, finished_at: new Date().toISOString() });
    throw e;
  }
}
