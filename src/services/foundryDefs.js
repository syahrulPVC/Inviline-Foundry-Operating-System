/**
 * Definisi murni (tanpa storage/JSON) untuk Foundry Readiness & Command
 * Overview, lompat cepat lintas modul, dan paket data modul terpadu —
 * dipakai readinessService, workspaceService, QuickJump dan scripts/check-i18n.mjs.
 */

// --- Readiness -----------------------------------------------------------------
/** Status kesiapan ringkas → kunci i18n `readiness.status_<s>`. */
export const READINESS_STATUS = ['READY', 'ATTENTION', 'IN_PRODUCTION'];
/** Sinyal per modul → kunci i18n `readiness.signal_<id>`. */
export const SIGNAL_IDS = ['qc', 'coverage', 'bundle', 'listing', 'cannibal', 'trends', 'ledger'];
export const SIGNAL_TONES = ['ok', 'warn', 'bad', 'none'];
/** Tingkat keparahan langkah, dari paling mendesak. */
export const SEVERITY = ['critical', 'high', 'medium', 'low'];
/** Kode langkah → kunci i18n `readiness.step_<code>` (urutan = prioritas di tingkat yang sama). */
export const STEP_CODES = [
  'QC_ALERTS',
  'QC_FAIL',
  'NEEDS_FIX',
  'NO_STYLES',
  'QC_PENDING',
  'SCHEDULE_OVERDUE',
  'COVERAGE_CRITICAL',
  'CANNIBAL_HIGH',
  'SCHEDULE_AT_RISK',
  'COVERAGE_GLYPHS',
  'COVERAGE_NO_DATA',
  'BUNDLE_INCOMPLETE',
  'LISTING_INCOMPLETE',
  'LINK_MISSING',
  'INVOICE_OVERDUE',
  'BUNDLE_CONFIRM',
  'CANNIBAL_MEDIUM',
  'LICENSE_EXPIRING',
  'ROYALTY_PENDING',
  'HANDOVER_PENDING',
];
/** Modul tujuan langkah → kunci i18n `readiness.goto_<mod>`. */
export const STEP_TARGETS = ['notes', 'catalog', 'coverage', 'cannibal', 'bundle', 'listing', 'ledger'];
export const SORTS = ['priority', 'score_desc', 'score_asc', 'code'];

// --- Lompat cepat ----------------------------------------------------------------
/** Modul tujuan lompat cepat → kunci i18n `jump.to_<id>` & `jump.hint_<id>`. */
export const JUMP_IDS = ['readiness', 'coverage', 'bundle', 'listing', 'cannibal', 'ledger'];

// --- Paket data modul ------------------------------------------------------------
/** Bagian paket → kunci i18n `workspace.section_<id>`. */
export const WORKSPACE_SECTIONS = ['coverage', 'checklist', 'listing', 'ledger', 'trends', 'reviews'];
/** Kode error impor → kunci i18n `workspace.err_<code>`. */
export const WORKSPACE_ERRORS = ['IMPORT_JSON', 'IMPORT_KIND', 'IMPORT_VERSION', 'IMPORT_SIZE', 'IMPORT_EMPTY'];
