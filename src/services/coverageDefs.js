/**
 * Definisi murni (tanpa storage/JSON) untuk Language & Glyph Coverage Matrix —
 * dipakai coverageService dan scripts/check-i18n.mjs.
 */
// ---------------------------------------------------------------------------
// Definisi blok & bahasa
// ---------------------------------------------------------------------------
/**
 * Blok karakter yang dipantau. `groups` = id grup X-Ray (glyphStandards.json),
 * `features` = fitur OpenType yang ikut menentukan kelengkapan blok.
 */
export const COVERAGE_BLOCKS = [
  { id: 'basic_latin', groups: ['uppercase', 'lowercase', 'punctuation', 'whitespace'] },
  { id: 'latin_ext', groups: ['latin1_accents'] },
  { id: 'figures', groups: ['numerals'], features: ['tnum'] },
  { id: 'punct_currency', groups: ['currency_symbols', 'typographic_punct'] },
  { id: 'alternates', features: ['liga', 'dlig', 'calt', 'salt', 'swsh'] },
];
export const BLOCK_IDS = COVERAGE_BLOCKS.map((b) => b.id);
export const BLOCK_STATUS = ['AUTO', 'COMPLETE', 'PARTIAL', 'MISSING', 'NA'];

/**
 * Bahasa/region target. `chars` = karakter khusus di luar Basic Latin.
 * Bahasa tanpa karakter khusus cukup mengandalkan blok Basic Latin.
 */
export const LANGUAGES = [
  { id: 'en', region: 'global', chars: '' },
  { id: 'id', region: 'sea', chars: '' },
  { id: 'vi', region: 'sea', chars: 'ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ' },
  { id: 'fr', region: 'west_eu', chars: 'àâæçéèêëîïôœùûüÿÀÂÆÇÉÈÊËÎÏÔŒÙÛÜŸ«»' },
  { id: 'de', region: 'west_eu', chars: 'äöüßÄÖÜ„“' },
  { id: 'es', region: 'west_eu', chars: 'áéíñóúüÁÉÍÑÓÚÜ¿¡' },
  { id: 'pt', region: 'west_eu', chars: 'áâãàçéêíóôõúÁÂÃÀÇÉÊÍÓÔÕÚ' },
  { id: 'it', region: 'west_eu', chars: 'àèéìíîòóùúÀÈÉÌÍÎÒÓÙÚ' },
  { id: 'nl', region: 'west_eu', chars: 'éëïóöüÉËÏÓÖÜ' },
  { id: 'nordic', region: 'west_eu', chars: 'åæøäöÅÆØÄÖ' },
  { id: 'pl', region: 'central_eu', chars: 'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ' },
  { id: 'cs', region: 'central_eu', chars: 'áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ' },
  { id: 'tr', region: 'turkic', chars: 'çğıöşüÇĞİÖŞÜ' },
];
export const LANGUAGE_IDS = LANGUAGES.map((l) => l.id);
export const REGIONS = ['global', 'sea', 'west_eu', 'central_eu', 'turkic'];
export const LANGUAGE_STATUS = ['AUTO', 'SUPPORTED', 'PARTIAL', 'PLANNED', 'NOT_PLANNED'];
/** Status efektif bahasa (setelah AUTO diselesaikan). */
export const LANGUAGE_EFFECTIVE = ['SUPPORTED', 'PARTIAL', 'PLANNED', 'NOT_PLANNED', 'UNVERIFIED', 'NO_DATA'];
export const PRIORITY_LEVELS = ['HIGH', 'MEDIUM', 'LOW'];
export const READINESS = ['READY', 'GAPS', 'CRITICAL', 'NO_DATA'];
