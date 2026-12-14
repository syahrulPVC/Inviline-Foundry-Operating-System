/**
 * csv — util CSV murni (tanpa DOM/storage), dipakai csvService & bisa diuji di Node.
 *
 *  - Ekspor: UTF-8 dengan BOM (﻿) agar Excel membaca aksen/simbol dengan benar,
 *    pemisah koma, baris CRLF, escaping RFC 4180 (kutip ganda digandakan; sel berisi
 *    koma, kutip, CR/LF, atau spasi tepi selalu dikutip).
 *  - Proteksi formula injection: sel teks yang diawali = + - @ TAB CR diberi awalan `'`
 *    (kecuali angka murni seperti -12.5); awalan ini dibuang lagi saat impor.
 *  - Impor: parser state-machine — BOM dibuang, sel ber-kutip & multiline, CRLF/LF/CR,
 *    pemisah `,` / `;` / TAB dideteksi dari baris header (Excel lokal Indonesia memakai `;`).
 *  - Multi-value dalam satu sel dipisah `|`; `|` atau `\` literal di dalam nilai di-escape
 *    menjadi `\|` / `\\` sehingga bolak-balik ekspor → impor tidak merusak data.
 */

export const CSV_BOM = '﻿';
export const MULTI_SEP = '|';
export const CSV_DELIMITERS = [',', ';', '\t'];

const FORMULA_RE = /^[=+\-@\t\r]/;
const NUMERIC_RE = /^[+-]?(\d+([.,]\d+)?|[.,]\d+)$/;

/** Satu nilai → teks sel CSV (sudah di-escape bila perlu). */
export function escapeCell(value, delimiter = ',') {
  if (value == null) return '';
  let s = typeof value === 'string' ? value : typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value);
  if (typeof value === 'string' && FORMULA_RE.test(s) && !NUMERIC_RE.test(s.trim())) s = `'${s}`;
  const mustQuote = s.includes('"') || s.includes(delimiter) || /[\r\n]/.test(s) || /^\s|\s$/.test(s);
  return mustQuote ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Array baris (array of array) → teks CSV lengkap dengan BOM. */
export function toCsv(rows, { delimiter = ',', bom = true } = {}) {
  const body = rows.map((r) => r.map((v) => escapeCell(v, delimiter)).join(delimiter)).join('\r\n');
  return (bom ? CSV_BOM : '') + body + '\r\n';
}

/** Buang awalan `'` proteksi formula dari sel impor. */
export function unprotect(s) {
  return typeof s === 'string' && s.length > 1 && s[0] === "'" && FORMULA_RE.test(s.slice(1)) ? s.slice(1) : s;
}

/** Deteksi pemisah dari baris pertama (di luar kutip). */
export function detectDelimiter(text) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === '\n' || ch === '\r')) break;
    else if (!inQuotes && ch in counts) counts[ch] += 1;
  }
  return CSV_DELIMITERS.reduce((best, d) => (counts[d] > counts[best] ? d : best), ',');
}

export class CsvParseError extends Error {
  constructor(code, params = {}) {
    super(code);
    this.code = code;
    this.params = params;
  }
}

/**
 * Parse teks CSV → { delimiter, rows: [{ line, cells: string[] }] }.
 * `line` = nomor baris fisik (1-based) tempat record dimulai — dipakai pesan error.
 * Baris yang seluruh selnya kosong dilewati. Kutip yang tidak ditutup → CsvParseError('UNTERMINATED_QUOTE').
 */
export function parseCsv(input, { delimiter, maxRows = Infinity } = {}) {
  let text = String(input ?? '');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const delim = delimiter ?? detectDelimiter(text);
  const rows = [];
  let cells = [];
  let cell = '';
  let inQuotes = false;
  let quotedCell = false;
  let line = 1;
  let startLine = 1;
  const pushCell = () => {
    cells.push(cell);
    cell = '';
    quotedCell = false;
  };
  const pushRow = () => {
    pushCell();
    if (cells.some((c) => c.trim() !== '')) {
      rows.push({ line: startLine, cells });
      if (rows.length > maxRows) throw new CsvParseError('TOO_MANY_ROWS', { max: maxRows - 1 });
    }
    cells = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else inQuotes = false;
      } else {
        if (ch === '\n' || (ch === '\r' && text[i + 1] !== '\n')) line += 1;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.trim() === '' && !quotedCell) {
      // Kutip pembuka (spasi sebelum kutip diabaikan).
      cell = '';
      inQuotes = true;
      quotedCell = true;
    } else if (ch === delim) {
      pushCell();
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      pushRow();
      line += 1;
      startLine = line;
    } else if (!(quotedCell && /\s/.test(ch))) {
      // Teks setelah kutip penutup (selain spasi) digabung apa adanya — toleran terhadap CSV longgar.
      cell += ch;
    }
  }
  if (inQuotes) throw new CsvParseError('UNTERMINATED_QUOTE', { line: startLine });
  if (cell !== '' || cells.length) pushRow();
  return { delimiter: delim, rows };
}

/** Gabungkan beberapa nilai ke satu sel (escape `\` dan `|`). */
export function joinMulti(values) {
  return (Array.isArray(values) ? values : [])
    .map((v) => String(v ?? '').trim())
    .filter(Boolean)
    .map((v) => v.replace(/\\/g, '\\\\').replace(/\|/g, '\\|'))
    .join(` ${MULTI_SEP} `);
}

/** Pecah sel multi-value (`a | b \| c`) → ['a', 'b | c']; nilai kosong dibuang. */
export function splitMulti(cell) {
  const s = String(cell ?? '');
  const out = [];
  let cur = '';
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '\\' && (s[i + 1] === '|' || s[i + 1] === '\\')) {
      cur += s[i + 1];
      i += 1;
    } else if (ch === MULTI_SEP) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((v) => v.trim()).filter(Boolean);
}

/** Unduh teks CSV sebagai file (browser). */
export function downloadCsv(fileName, text) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
