// Memeriksa: (1) setiap kunci t('...') statis di src/ ada di id & en,
// (2) kunci dinamis dari kode status/error/worker ada, (3) id & en punya set kunci sama.
import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { messages } from '../src/i18n/messages.js';
import { PRESET_CATEGORIES, categoryKey } from '../src/data/categories.js';
import { COVERAGE_BLOCKS, BLOCK_STATUS, LANGUAGES, REGIONS, LANGUAGE_STATUS, LANGUAGE_EFFECTIVE, READINESS, PRIORITY_LEVELS } from '../src/services/coverageDefs.js';
import { RISK_LEVELS, OVERLAP_REASONS, SUGGESTIONS, LIFECYCLES, REVIEW_STATUS, TREND_KINDS, MOMENTUM, TREND_PRIORITY, TREND_COVERAGE, TREND_ERRORS } from '../src/services/insightDefs.js';
import { READINESS_STATUS, SIGNAL_IDS, SIGNAL_TONES, SEVERITY, STEP_CODES, STEP_TARGETS, SORTS, JUMP_IDS, WORKSPACE_SECTIONS, WORKSPACE_ERRORS } from '../src/services/foundryDefs.js';
import { ROLES, AUTH_ERRORS, AUTH_SOURCES } from '../src/services/authService.js';
import { ADMIN_ACTIONS, REVIEW_ROLES } from '../src/services/accessPolicy.js';
import { TIERS, SUBMISSION_FLAGS, SUBMISSION_STATUS, REVIEW_DECISIONS, REVIEW_VIEWS, SET_STATUS, SUBMISSION_ERRORS } from '../src/services/sketchDefs.js';
import { GATE_GROUPS, GATE_ITEMS, LICENSE_FIELDS, PRICE_FIELDS, TIER_REASONS } from '../src/services/releaseGate.js';
import { COLUMN_ROLES, DATE_ORDERS, MARKET_ERRORS, MARKET_KINDS, KIND_METRICS, SKIP_REASONS } from '../src/services/marketCsv.js';
import { IMPORT_MODES, VERDICTS } from '../src/services/marketService.js';
import { LINK_ROW_STATUS, PLAIN_COLUMNS, linkColumns } from '../src/services/inventoryService.js';
import { EXTRAS } from '../src/services/foundryCheck.js';
import { MARK_IDS, SHAPE_CHARS, SUFFIX_EXAMPLES, tipCode } from '../src/services/glyphGuide.js';
import { STORAGE_ACTIONS, STORAGE_ERRORS } from '../src/lib/foundryStorage.js';
import { STORAGE_BACKENDS, STORAGE_ISSUES } from '../src/lib/supabase.js';
import { REALTIME_STATES, REALTIME_ERRORS, ROLE_SOURCES, MIGRATION_STATES } from '../src/lib/realtimeDefs.js';
import { CSV_DATASET_IDS, CSV_ERRORS, CSV_MODES, CSV_EMPTY_POLICIES, CSV_ROW_ACTIONS, CSV_SKIP_REASONS, CSV_COLUMN_TYPES } from '../src/services/csvDefs.js';
import { ROYALTY_STATUS, LICENSE_TYPES, LICENSE_SCOPES, INVOICE_STATUS, HANDOVER_STATUS, VALIDITY } from '../src/services/ledgerDefs.js';

const root = fileURLToPath(new URL('../src/', import.meta.url));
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
  catalog: ['cards', 'table'].map((x) => `layout_${x}`),
  inv: [...PLAIN_COLUMNS, ...linkColumns([]).filter((c) => c.kind === 'field').map((c) => c.id)].map((c) => `col_${c}`).concat(LINK_ROW_STATUS.map((s) => `row_${s}`)),
  stage: ['DRAFT', 'QC_PASSED', 'NEEDS_FIX', 'READY_FOR_MARKETING', 'PUBLISHED'],
  health: ['LAUNCHED', 'OVERDUE', 'BLOCKED', 'AT_RISK', 'ON_TRACK', 'NO_DATE'].flatMap((h) => [h, `${h}_hint`]),
  nav: ['control', 'catalog', 'tracking', 'marketing', 'notes', 'watchdog', 'system', 'bundle', 'listing', 'coverage', 'ledger', 'cannibal', 'trends', 'readiness', 'guidelines', 'reader', 'submissions', 'detections', 'review'],
  // Sidebar: nama board, label & tooltip item dari src/components/sidebar/navConfig.js
  sidebar: ['general', 'production', 'designer', 'marketing', 'system'].flatMap((b) => [`board_${b}`, `board_${b}_short`])
    .concat(['production', 'designer', 'marketing', 'system'].map((b) => `board_${b}_team`))
    .concat(['overview', 'readiness', 'catalog', 'lab', 'styles', 'watchdog', 'notes', 'release', 'coverage', 'bundle', 'cannibal', 'schedule', 'channels', 'listing', 'ledger', 'trends', 'analytics', 'settings', 'backup', 'csv', 'shortcuts', 'guidelines', 'reader', 'submissions', 'detections', 'review'].flatMap((i) => [`item_${i}`, `hint_${i}`])),
  tab: ['details', 'styles', 'specimen', 'waterfall', 'metrics', 'glyphs', 'schedule'],
  coverage: ['uppercase', 'lowercase', 'numerals', 'punctuation', 'whitespace', 'latin1_accents', 'currency_symbols', 'typographic_punct', 'basic_latin'],
  schedule: ['target_launch_date', 'qc_pass_date', 'update_date'].flatMap((k) => [k, `${k}_hint`]).concat(['channel_scheduled', 'channel_live']),
  channel_status: ['NOT_STARTED', 'IN_PROGRESS', 'SCHEDULED', 'LIVE', 'PAUSED'],
  job_status: ['QUEUED', 'RUNNING', 'DONE', 'FAILED'],
  note_type: ['NOTE', 'QC_ALERT', 'HANDOVER'],
  channels: ['group_MARKETPLACE', 'group_SHOWCASE'],
  fstype: ['INSTALLABLE', 'RESTRICTED', 'PREVIEW_PRINT', 'EDITABLE', 'NO_SUBSETTING', 'BITMAP_ONLY'],
  lang: ['id', 'en'],
  // Listing Vault & Release Bundle Checklist (src/services/releaseKitService.js)
  listing: ['display_title', 'tagline', 'short_desc', 'long_desc', 'pairing', 'bullets', 'tags'].map((k) => `field_${k}`)
    .concat(['cover', 'specimen', 'metadata'].map((k) => `asset_${k}`))
    .concat(['NONE', 'DRAFT', 'REVISION', 'READY'].map((k) => `asset_status_${k}`))
    .concat(['tip_reuse', 'tip_status', 'tip_sync']),
  bundle: ['NOT_STARTED', 'IN_PROGRESS', 'COMPLETE', 'RELEASE_READY'].map((s) => `state_${s}`)
    .concat(['naming', 'files', 'visual', 'license', 'handover'].map((g) => `group_${g}`))
    .concat(['version_consistent', 'naming_consistent', 'formats_complete', 'family_complete', 'specimen_ready', 'preview_ready', 'license_included', 'qc_passed', 'listing_ready', 'handover_done'].flatMap((k) => [`item_${k}`, `item_${k}_hint`]))
    .concat(['no_version', 'version_mixed', 'version_mismatch', 'version_ok', 'no_styles', 'naming_ok', 'naming_partial', 'formats', 'formats_none', 'family_files', 'assets_ready', 'no_channels', 'license_found', 'license_missing', 'qc_alerts', 'qc_fail', 'qc_pass', 'qc_partial', 'listing', 'handover_notes', 'handover_none'].map((k) => `sig_${k}`)),
  // Language & Glyph Coverage Matrix (src/services/coverageService.js)
  glyphcov: COVERAGE_BLOCKS.flatMap((b) => [`block_${b.id}`, `block_${b.id}_short`, `block_${b.id}_hint`])
    .concat(['COMPLETE', 'PARTIAL', 'MISSING', 'NA', 'NO_DATA'].map((s) => `bstatus_${s}`))
    .concat(BLOCK_STATUS.map((s) => `bset_${s}`))
    .concat(LANGUAGES.map((l) => `lang_${l.id}`))
    .concat(REGIONS.map((r) => `region_${r}`))
    .concat(LANGUAGE_STATUS.map((s) => `lset_${s}`))
    .concat(LANGUAGE_EFFECTIVE.map((s) => `lstatus_${s}`))
    .concat(READINESS.map((s) => `ready_${s}`))
    .concat(PRIORITY_LEVELS.map((s) => `level_${s}`)),
  // Licensing & Royalty Ledger (src/services/ledgerService.js)
  ledger: ROYALTY_STATUS.map((s) => `rstatus_${s}`)
    .concat(LICENSE_TYPES.map((s) => `ltype_${s}`))
    .concat(LICENSE_SCOPES.map((s) => `scope_${s}`))
    .concat(INVOICE_STATUS.map((s) => `invoice_${s}`))
    .concat(HANDOVER_STATUS.map((s) => `handover_${s}`))
    .concat(VALIDITY.map((s) => `valid_${s}`))
    .concat(['royalties', 'licenses'].map((s) => `tab_${s}`))
    .concat(['channel', 'font', 'period'].map((s) => `by_${s}`))
    .concat(['ROYALTY_INVALID', 'LICENSE_INVALID', 'IMPORT_JSON', 'IMPORT_KIND', 'IMPORT_VERSION', 'IMPORT_SIZE', 'IMPORT_EMPTY'].map((c) => `err_${c}`)),
  // Internal Cannibalization Check (src/services/cannibalService.js)
  cannibal: RISK_LEVELS.map((s) => `risk_${s}`)
    .concat(OVERLAP_REASONS.map((s) => `reason_${s}`))
    .concat(SUGGESTIONS.map((s) => `sug_${s}`))
    .concat(LIFECYCLES.map((s) => `life_${s}`))
    .concat(REVIEW_STATUS.map((s) => `review_${s}`)),
  // Trend Radar (src/services/trendService.js)
  trends: TREND_KINDS.map((s) => `kind_${s}`)
    .concat(MOMENTUM.map((s) => `mom_${s}`))
    .concat(TREND_PRIORITY.map((s) => `prio_${s}`))
    .concat(TREND_COVERAGE.flatMap((s) => [`cov_${s}`, `advice_${s}`]))
    .concat(TREND_ERRORS.map((s) => `err_${s}`))
    .concat(['opportunity', 'priority', 'momentum', 'name', 'updated'].map((s) => `sort_${s}`)),
  // Foundry Readiness & Command Overview (src/services/readinessService.js)
  readiness: READINESS_STATUS.flatMap((s) => [`status_${s}`, `status_${s}_hint`])
    .concat(SIGNAL_IDS.flatMap((s) => [`signal_${s}`, `signal_${s}_hint`]))
    .concat(SEVERITY.map((s) => `sev_${s}`))
    .concat(STEP_CODES.map((s) => `step_${s}`))
    .concat(SORTS.map((s) => `sort_${s}`))
    .concat(SIGNAL_TONES.map((s) => `tone_${s}`))
    .concat(STEP_TARGETS.map((s) => `goto_${s}`)),
  // Pemeriksaan ala MyFonts (src/components/submissions/FoundryChecks.jsx)
  foundry: ['charset_ok', 'charset_bad', 'bearing_ok', 'bearing_bad', 'bearing_skip', 'bearing_italic', 'bearing_none', 'currency_ok', 'currency_bad', 'family_ok', 'family_bad', 'script_latin', 'script_only', ...Object.keys(EXTRAS).map((x) => `extra_${x}`)],
  reader: ['files'],
  // Analitik kanal (src/services/marketCsv.js, marketService.js)
  mkt: COLUMN_ROLES.map((k) => `role_${k}`)
    .concat(MARKET_KINDS.map((k) => `kind_${k}`))
    .concat(Object.values(KIND_METRICS).flat().concat('conversion', 'average').map((k) => `m_${k}`))
    .concat(DATE_ORDERS.map((k) => `order_${k}`))
    .concat(SKIP_REASONS.map((k) => `skip_${k}`))
    .concat(IMPORT_MODES.map((k) => `mode_${k}`))
    .concat(VERDICTS.flatMap((k) => [`verdict_${k}`, `verdict_${k}_hint`]))
    .concat(['need_channel', 'need_kind', 'need_month', 'need_rows']),
  // Gerbang rilis & harga (src/services/releaseGate.js)
  gate: GATE_ITEMS.flatMap((k) => [`item_${k}`, `state_${k}`])
    .concat(PRICE_FIELDS.map((k) => `price_${k}`))
    .concat(LICENSE_FIELDS.map((k) => `license_${k}`))
    .concat(TIER_REASONS.map((k) => `tier_${k}`))
    .concat(GATE_GROUPS.map((k) => `group_${k}`)),
  // Lompat cepat lintas modul (src/components/QuickJump.jsx)
  jump: JUMP_IDS.flatMap((s) => [`to_${s}`, `hint_${s}`]),
  // Paket data modul terpadu (src/services/workspaceService.js)
  workspace: WORKSPACE_SECTIONS.map((s) => `section_${s}`)
    .concat(WORKSPACE_ERRORS.map((c) => `err_${c}`)),
  // Polisi Font: verdict, keyakinan & kode alasan dari src/services/fontWatchdog.js
  watchdog: ['verdict_LOW', 'verdict_REVIEW', 'verdict_HIGH', 'confidence_HIGH', 'confidence_MEDIUM', 'confidence_LOW']
    .concat(['visual', 'key_letters', 'xheight', 'width', 'name', 'category', 'proxy', 'img_glyphs', 'img_hproj', 'img_aspect', 'img_vproj', 'img_stroke', 'img_known', 'img_contour'].map((c) => `reason_${c}`))
    .concat(['known', 'free', 'hproj', 'aspect', 'vproj', 'stroke', 'contour', 'crossings', 'density', 'charAspect'].map((k) => `sig_${k}`))
    .concat(['EMPTY', 'SPARSE', 'DENSE', 'NOISY'].map((k) => `fb_issue_${k}`))
    .concat(['fb_sample_poster', 'fb_sample_paper', 'fb_sample_small', 'tab_index', 'tab_index_hint', 'tab_font', 'tab_font_hint', 'tab_image', 'tab_image_hint']),
  // Gerbang login admin (src/services/authService.js, src/components/auth/AdminLoginGate.jsx)
  // Peran sesi admin/team: tab login, label form per akun, badge sidebar.
  auth: ROLES.flatMap((r) => [`role_${r}`, `role_short_${r}`, `badge_role_${r}`, `badge_short_${r}`])
    .concat(REVIEW_ROLES.map((r) => `foundry_role_${r}`))
    .concat(['access', 'login', 'account'].flatMap((h) => [`help_topic_${h}`, `help_topic_${h}_hint`]))
    .concat(AUTH_ERRORS.map((c) => `err_${c}`))
    .concat(['production', 'coverage', 'distribution', 'readiness'].flatMap((f) => [`flow_${f}`, `flow_${f}_hint`]))
    .concat(['DEVELOPMENT', 'PRODUCTION'].map((m) => `env_mode_${m}`))
    .concat(AUTH_SOURCES.map((s) => `env_source_${s}`))
    .concat(['password_show', 'password_hide']),
  // Pembatasan akses peran (src/services/accessPolicy.js, src/components/auth/AdminAccessRequired.jsx)
  access: ADMIN_ACTIONS.map((a) => `action_${a}`)
    .concat(['production', 'qc', 'coverage', 'readiness'].map((k) => `team_can_${k}`))
    .concat(['ledger', 'core', 'data'].map((k) => `team_cannot_${k}`)),
  // Storage file biner (src/lib/foundryStorage.js, src/lib/supabase.js, src/components/storage/StorageSync.jsx)
  storage: STORAGE_ACTIONS.map((a) => `action_${a}`)
    .concat(STORAGE_ERRORS.map((c) => `err_${c}`))
    .concat(STORAGE_BACKENDS.flatMap((b) => [`badge_${b}`, `badge_short_${b}`, `backend_${b}`]))
    .concat(STORAGE_ISSUES.map((i) => `issue_${i}`))
    .concat(['uploading', 'quota_cloud', 'quota_local']),
  // Real-Time Database (src/lib/realtimeSync.js, src/lib/realtimeDefs.js, StorageSync.jsx)
  realtime: REALTIME_STATES.flatMap((st) => [`state_${st}`, `badge_${st}`, `badge_short_${st}`])
    .concat(REALTIME_ERRORS.map((c) => `err_${c}`))
    .concat(ROLE_SOURCES.map((x) => `source_${x}`))
    .concat(MIGRATION_STATES.map((x) => `migration_${x}`))
    .concat(['note_live', 'note_local', 'note_admin', 'note_team']),
  // Import / Export CSV terstruktur (src/services/csvService.js, src/components/csv/CsvDataPanel.jsx)
  csv: CSV_DATASET_IDS.flatMap((d) => [`ds_${d}`, `ds_${d}_hint`])
    .concat(CSV_ERRORS.map((c) => `err_${c}`))
    .concat(CSV_MODES.flatMap((m) => [`mode_${m}`, `mode_${m}_hint`]))
    .concat(CSV_EMPTY_POLICIES.flatMap((p) => [`empty_${p}`, `empty_${p}_hint`]))
    .concat(['all', ...CSV_ROW_ACTIONS].map((a) => `action_${a}`))
    .concat(CSV_SKIP_REASONS.map((r) => `skip_${r}`))
    .concat(CSV_COLUMN_TYPES.map((x) => `type_${x}`))
    .concat(['total', 'valid', 'create', 'update', 'skip', 'error'].map((s) => `stat_${s}`)),
  // Setoran font designer (src/services/sketchDefs.js)
  guidelines: TIERS.map((x) => `tier_${x}`),
  submissions: SUBMISSION_FLAGS.flatMap((f) => [`flag_${f}`, `flag_detail_${f}`])
    .concat('flag_PASS', REVIEW_VIEWS.map((v) => `view_${v}`))
    .concat(SUBMISSION_STATUS.map((s) => `status_${s}`))
    .concat(REVIEW_DECISIONS.map((d) => `decision_${d}`))
    .concat(SET_STATUS.map((s) => `set_${s}`))
    .concat(SUBMISSION_ERRORS.map((c) => `err_${c}`))
    .concat(Object.keys(SUFFIX_EXAMPLES).map((s) => `sethint_${s}`)),
  // Saran bentuk glyph (src/services/glyphGuide.js)
  glyphtip: MARK_IDS.map((m) => `mark_${m}`).concat(SHAPE_CHARS.map(tipCode)),
  category: PRESET_CATEGORIES.map(categoryKey),
  errors: ['EMPTY_FILE', 'FILE_TOO_LARGE', 'UNSUPPORTED_FORMAT', 'UNSUPPORTED_WOFF1', 'WOFF2_DECOMPRESS_FAILED', 'PARSE_FAILED', 'INVALID_INPUT', 'UNKNOWN', 'BACKUP_INVALID', 'BACKUP_NEWER', 'TRACKING_FORMAT', 'TRACKING_TAKEN', 'NAME_REQUIRED', 'NOT_FOUND', 'STYLE_NAME_REQUIRED', 'STYLE_EXISTS', 'CHANNEL_NAME_REQUIRED', 'CATEGORY_REQUIRED'].concat(MARKET_ERRORS),
};
for (const [ns, keys] of Object.entries(dyn)) keys.forEach((k) => used.add(`${ns}.${k}`));

// Kode catatan worker → kunci xray.*
const worker = readFileSync(join(root, 'workers/fontXrayWorker.js'), 'utf8');
for (const m of worker.matchAll(/(?:code:\s*|note\(\s*'\w+',\s*)'([A-Z0-9_]+)'/g)) {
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
