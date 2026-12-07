---
name: font-qc-audit
description: Aturan audit teknis font (OTF/TTF/WOFF2) untuk Inviline App — kelengkapan karakter wajib (A–Z, a–z, 0–9, tanda baca dasar) dan deteksi glyph kosong tanpa kontur. Gunakan saat menulis atau mengubah logika parser/audit font, menambah karakter wajib, atau meninjau hasil QC font.
---

# Font QC Audit — Standar Teknis Inviline

Skill ini adalah sumber kebenaran untuk logika audit font di Inviline App.
Kode yang menerapkannya:

- `src/data/glyphStandards.json` — daftar karakter wajib (data, bukan kode).
- `src/utils/fontParser.js` — parsing, ekstraksi metadata, dan audit.

Jika aturan di sini berubah, perbarui kedua file di atas dalam perubahan yang sama.

## 1. Format yang didukung

| Format | Signature (4 byte pertama) | Catatan |
|---|---|---|
| `.ttf` | `0x00010000` atau `true` | Outline TrueType (glyf) |
| `.otf` | `OTTO` | Outline CFF |
| `.woff2` | `wOF2` | Wajib didekompresi dulu (wawoff2) sebelum `opentype.parse` |

- Format ditentukan dari **signature biner**, bukan hanya ekstensi. Ekstensi yang tidak sesuai isi → tetap diproses sesuai isi, tetapi beri peringatan.
- File di luar daftar (mis. `.woff`, `.eot`, `.svg`, file bukan font) → tolak dengan pesan error yang jelas, jangan crash.
- Batas ukuran file: 20 MB.

## 2. Metadata wajib diekstrak

| Field | Sumber (tabel `name` / tabel lain) |
|---|---|
| Font Family | nameID 16 (Typographic Family) → fallback nameID 1 |
| Subfamily / Style | nameID 17 (Typographic Subfamily) → fallback nameID 2 |
| Full Name | nameID 4 |
| PostScript Name | nameID 6 |
| Version | nameID 5 |
| Units Per Em (UPM) | `head.unitsPerEm` |
| Jumlah glyph | `maxp.numGlyphs` / `font.numGlyphs` |
| Format outline | `truetype` atau `cff` |

Field kosong ditampilkan sebagai `—`, bukan disembunyikan. UPM di luar rentang 16–16384 adalah **FAIL** (melanggar spesifikasi OpenType).

## 3. Karakter wajib

| Kategori | Karakter |
|---|---|
| Uppercase | `A`–`Z` (26) |
| Lowercase | `a`–`z` (26) |
| Numerals | `0`–`9` (10) |
| Basic Punctuation | `. , : ; ! ? ' " - ( ) / & @ # % *` |
| Whitespace | spasi `U+0020` |

## 4. Aturan pengecekan per karakter

Untuk setiap karakter wajib, tentukan satu status:

1. **MISSING** — `charToGlyphIndex(char) === 0` (dipetakan ke `.notdef`) atau tidak ada di cmap.
2. **EMPTY** — glyph ada, tetapi path tidak memiliki kontur (`path.commands.length === 0`) **dan** karakter bukan whitespace.
3. **OK** — glyph ada dan memiliki kontur, atau glyph whitespace (boleh kosong).

### Pengecualian glyph kosong
Glyph berikut **boleh** tanpa kontur dan tidak boleh ditandai EMPTY:
- Karakter dengan properti Unicode `White_Space` (spasi, no-break space, em space, dst.).
- Karakter format zero-width: `U+200B`, `U+200C`, `U+200D`, `U+2060`, `U+FEFF`.
- Glyph tanpa unicode (mis. `.notdef`, `.null`) tidak ikut audit karakter.

Spasi tetap **wajib ada** di cmap — spasi yang hilang adalah MISSING.

## 5. Status kategori & keseluruhan

- Kategori **PASS** jika semua karakternya OK; selain itu **FAIL**, dengan daftar karakter MISSING dan EMPTY ditampilkan terpisah.
- Hasil keseluruhan **PASS** hanya jika semua kategori PASS dan UPM valid.
- Selain karakter wajib, lakukan **pemindaian seluruh glyph ber-unicode** untuk glyph kosong (non-whitespace) dan laporkan sebagai peringatan (tidak memengaruhi PASS/FAIL kategori wajib).

## 6. Pelaporan

- Tampilkan karakter beserta kode Unicode-nya (`A — U+0041`) agar karakter tak terlihat tetap terbaca.
- Pesan error parsing harus menjelaskan *apa* yang salah dan *apa* yang bisa dilakukan pengguna (mis. "File rusak atau bukan font. Coba ekspor ulang dari editor font.").
- Jangan pernah membiarkan exception mentah dari `opentype.js` sampai ke UI tanpa dibungkus.

## 7. Checklist saat mengubah kode audit

- [ ] Karakter baru ditambahkan ke `glyphStandards.json`, bukan di-hardcode di komponen.
- [ ] Pengecualian whitespace tetap berlaku.
- [ ] Error dibungkus `FontParseError` dengan `code` yang konsisten.
- [ ] Uji dengan minimal: satu TTF, satu OTF (CFF), satu WOFF2, dan satu file non-font.
