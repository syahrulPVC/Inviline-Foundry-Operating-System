// Memeriksa: (1) setiap kunci t('...') statis di src/ ada di id & en,
// (2) kunci dinamis dari kode status/error/worker ada, (3) id & en punya set kunci sama.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { messages } from '../src/i18n/messages.js';
import { PRESET_CATEGORIES, categoryKey } from '../src/data/categories.js';

const root = new URL('../src/', import.meta.url).pathname;
const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(jsx?|mjs)$/.test(f)) files.push(p);
  }
})(root);

const used = new Set();
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\bt\(\s*'([a-z_]+\.[A-Za-z0-9_.]+)'/g)) used.add(m[1]);
}

const dyn = {
  stage: ['DRAFT', 'QC_PASSED', 'NEEDS_FIX', 'READY_FOR_MARKETING', 'PUBLISHED'],
  health: ['LAUNCHED', 'OVERDUE', 'BLOCKED', 'AT_RISK', 'ON_TRACK', 'NO_DATE'].flatMap((h) => [h, `${h}_hint`]),
  nav: ['control', 'catalog', 'tracking', 'marketing', 'notes', 'watchdog', 'system'],
  // Sidebar: nama board, label & tooltip item dari src/components/sidebar/navConfig.js
  sidebar: ['general', 'production', 'marketing', 'system'].flatMap((b) => [`board_${b}`, `board_${b}_short`])
    .concat(['production', 'marketing', 'system'].map((b) => `board_${b}_team`))
    .concat(['overview', 'catalog', 'lab', 'styles', 'watchdog', 'notes', 'release', 'schedule', 'channels', 'analytics', 'settings', 'backup', 'shortcuts'].flatMap((i) => [`item_${i}`, `hint_${i}`])),
  tab: ['details', 'styles', 'specimen', 'waterfall', 'metrics', 'glyphs', 'schedule'],
  coverage: ['uppercase', 'lowercase', 'numerals', 'punctuation', 'whitespace', 'latin1_accents', 'currency_symbols', 'typographic_punct', 'basic_latin'],
  schedule: ['target_launch_date', 'qc_pass_date', 'update_date'].flatMap((k) => [k, `${k}_hint`]).concat(['channel_scheduled', 'channel_live']),
  channel_status: ['NOT_STARTED', 'IN_PROGRESS', 'SCHEDULED', 'LIVE', 'PAUSED'],
  job_status: ['QUEUED', 'RUNNING', 'DONE', 'FAILED'],
  note_type: ['NOTE', 'QC_ALERT', 'HANDOVER'],
  channels: ['group_MARKETPLACE', 'group_SHOWCASE'],
  fstype: ['INSTALLABLE', 'RESTRICTED', 'PREVIEW_PRINT', 'EDITABLE', 'NO_SUBSETTING', 'BITMAP_ONLY'],
  lang: ['id', 'en'],
  // Polisi Font: verdict, keyakinan & kode alasan dari src/services/fontWatchdog.js
  watchdog: ['verdict_LOW', 'verdict_REVIEW', 'verdict_HIGH', 'confidence_HIGH', 'confidence_MEDIUM', 'confidence_LOW']
    .concat(['visual', 'key_letters', 'xheight', 'width', 'name', 'category', 'proxy', 'img_glyphs', 'img_hproj', 'img_aspect', 'img_vproj', 'img_stroke', 'img_known', 'img_contour'].map((c) => `reason_${c}`))
    .concat(['known', 'free', 'hproj', 'aspect', 'vproj', 'stroke', 'contour', 'crossings', 'density', 'charAspect'].map((k) => `sig_${k}`))
    .concat(['EMPTY', 'SPARSE', 'DENSE', 'NOISY'].map((k) => `fb_issue_${k}`))
    .concat(['fb_sample_poster', 'fb_sample_paper', 'fb_sample_small', 'tab_index', 'tab_index_hint', 'tab_font', 'tab_font_hint', 'tab_image', 'tab_image_hint']),
  category: PRESET_CATEGORIES.map(categoryKey),
  errors: ['EMPTY_FILE', 'FILE_TOO_LARGE', 'UNSUPPORTED_FORMAT', 'UNSUPPORTED_WOFF1', 'WOFF2_DECOMPRESS_FAILED', 'PARSE_FAILED', 'INVALID_INPUT', 'UNKNOWN', 'BACKUP_INVALID', 'BACKUP_NEWER', 'TRACKING_FORMAT', 'TRACKING_TAKEN', 'NAME_REQUIRED', 'NOT_FOUND', 'STYLE_NAME_REQUIRED', 'STYLE_EXISTS', 'CHANNEL_NAME_REQUIRED', 'CATEGORY_REQUIRED'],
};
for (const [ns, keys] of Object.entries(dyn)) keys.forEach((k) => used.add(`${ns}.${k}`));

// Kode catatan worker → kunci xray.*
const worker = readFileSync(join(root, 'workers/fontXrayWorker.js'), 'utf8');
for (const m of worker.matchAll(/code:\s*'([A-Z0-9_]+)'/g)) {
  const c = m[1];
  if (c.startsWith('CHARSET_')) used.add('xray.CHARSET');
  else if (/^FEATURE_.+_ABSENT$/.test(c)) used.add('xray.FEATURE_ABSENT');
  else if (!(dyn.errors.includes(c))) used.add(`xray.${c}`);
}

let bad = 0;
for (const lang of Object.keys(messages)) {
  for (const k of used) if (!(k in messages[lang])) { console.error(`[${lang}] missing: ${k}`); bad++; }
}
const idKeys = Object.keys(messages.id), enKeys = new Set(Object.keys(messages.en));
for (const k of idKeys) if (!enKeys.has(k)) { console.error(`[en] missing (present in id): ${k}`); bad++; }
for (const k of enKeys) if (!(k in messages.id)) { console.error(`[id] missing (present in en): ${k}`); bad++; }

if (bad) { console.error(`\n${bad} masalah i18n.`); process.exit(1); }
console.log(`i18n OK — ${used.size} kunci dipakai, ${idKeys.length} kunci per bahasa.`);
