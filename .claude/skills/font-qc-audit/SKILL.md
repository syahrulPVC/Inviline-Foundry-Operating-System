---
name: font-qc-audit
description: Aturan audit teknis font (OTF/TTF/WOFF2) untuk Inviline App — metadata, UPM, metrik vertikal (ascender, cap-height, x-height, baseline, descender), kelengkapan karakter wajib (A–Z, a–z, 0–9, tanda baca dasar), deteksi glyph kosong, dan deteksi fitur OpenType (liga, calt, ss01, kern, dst.). Gunakan saat menulis atau mengubah logika X-Ray/parser font, menambah karakter wajib, atau meninjau hasil QC font.
---

# Font QC Audit — Standar Teknis Inviline

Skill ini adalah sumber kebenaran untuk logika X-Ray font di Inviline App.
Kode yang menerapkannya:

- `src/data/glyphStandards.json` — karakter wajib, karakter informasional, daftar fitur OpenType yang dikenali, preset pasangan kerning, batas UPM & ukuran file (data, bukan kode).
- `src/workers/fontXrayWorker.js` — parsing (`opentype.js`), dekompresi WOFF2 (`woff2-encoder/decompress`), ekstraksi metadata/metrik/fitur, audit, dan status PASS/FAIL. Berjalan sebagai Web Worker di browser dan sebagai modul biasa di Node.
- `src/services/fontPipeline.js` — menyimpan hasil ke `font_releases_and_xray`, membuat `QC_ALERT` saat FAIL, memperbarui `stage_status`.

Jika aturan di sini berubah, perbarui file di atas dalam perubahan yang sama, dan naikkan `XRAY_ENGINE_VERSION` di worker.

## 0. Prinsip

- **Deterministik**: input byte yang sama → `summary` yang sama. Tidak ada waktu/acak di dalam laporan.
- **Tidak pernah crash ke UI**: semua kegagalan dibungkus `FontParseError { code, message }`.
- **Jujur**: nilai yang tidak bisa dibaca dilaporkan `null`/`—` beserta alasannya, bukan diganti 0.

## 1. Format yang didukung

| Format | Signature (4 byte pertama) | Catatan |
|---|---|---|
| `.ttf` | `0x00010000` atau `true` | Outline TrueType (glyf) |
| `.otf` | `OTTO` | Outline CFF |
| `.woff2` | `wOF2` | Didekompresi dulu dengan `woff2-encoder/decompress` sebelum `opentype.parse` |

- Format ditentukan dari **signature biner**, bukan ekstensi. Ekstensi yang tidak sesuai isi → tetap diproses sesuai isi + peringatan `EXT_MISMATCH`.
- `.woff` (v1), `.eot`, `.svg`, file bukan font → tolak (`UNSUPPORTED_FORMAT`) dengan pesan yang jelas.
- Batas ukuran file: 20 MB (`FILE_TOO_LARGE`). File 0 byte → `EMPTY_FILE`.

## 2. Metadata wajib diekstrak

| Field | Sumber |
|---|---|
| Font Family | nameID 16 (Typographic Family) → fallback nameID 1 |
| Subfamily / Style | nameID 17 → fallback nameID 2 |
| Full Name | nameID 4 |
| PostScript Name | nameID 6 |
| Version | nameID 5 |
| Units Per Em (UPM) | `head.unitsPerEm` |
| Glyph Count | `maxp.numGlyphs` |
| Outline | `TrueType` / `CFF` |
| Weight/Width class, fsType, italic angle, sumbu variable | `OS/2`, `post`, `fvar` |

Aturan:
- Field kosong ditampilkan `—`, bukan disembunyikan.
- Font Family kosong → **error** `META_FAMILY_MISSING`. Version/PostScript kosong → warning.
- UPM di luar 16–16384 → **error** `UPM_INVALID`. UPM selain 1000/2048 → info.
- `fsType` bit Restricted (0x0002) → warning lisensi.

## 3. Metrik vertikal

Semua nilai dalam unit font (relatif UPM). Baseline = 0 menurut definisi.

| Metrik | Sumber utama | Fallback / verifikasi |
|---|---|---|
| Ascender | `hhea.ascender` | tinggi glyph `d`/`h` |
| Descender | `hhea.descender` | dasar glyph `p`/`g` |
| Cap Height | `OS/2.sCapHeight` | `yMax` glyph `H` |
| x-Height | `OS/2.sxHeight` | `yMax` glyph `x` |
| Typo / Win metrics | `OS/2.sTypo*`, `usWin*` | — |

Aturan:
- Ascender ≤ 0 → **error** `METRIC_ASCENDER`. Descender ≥ 0 → **error** `METRIC_DESCENDER`.
- x-height > cap height → **error** `METRIC_XH_GT_CAP`.
- Cap height > ascender → warning `METRIC_CAP_GT_ASC`.
- Nilai OS/2 berbeda > 2% UPM dari tinggi glyph terukur → warning `METRIC_CAP_DRIFT` / `METRIC_XH_DRIFT`.
- `usWinAscent` < tinggi ascender glyph → warning `METRIC_WIN_CLIP` (risiko clipping di Windows).
- Sumber nilai (OS/2 vs bbox glyph) dicatat di `metrics.sources`.

## 4. Karakter wajib

| Kategori | Karakter |
|---|---|
| Uppercase | `A`–`Z` (26) |
| Lowercase | `a`–`z` (26) |
| Numerals | `0`–`9` (10) |
| Basic Punctuation | `. , : ; ! ? ' " - ( ) / & @ # % *` |
| Whitespace | spasi `U+0020` |

Karakter **informasional** (tidak memengaruhi PASS/FAIL, ditampilkan sebagai % coverage): aksen Latin-1 (Western European), simbol & mata uang, tanda baca tipografis.

### Status per karakter
1. **MISSING** — `charToGlyphIndex(char) === 0` (ke `.notdef`) atau tidak ada di cmap.
2. **EMPTY** — glyph ada tetapi tanpa kontur **dan** bukan whitespace/zero-width.
3. **OK** — glyph ada dan berkontur, atau whitespace (boleh kosong).

Pengecualian glyph kosong: karakter `White_Space` Unicode dan zero-width `U+200B`, `U+200C`, `U+200D`, `U+2060`, `U+FEFF`. Glyph tanpa unicode (`.notdef`, `.null`) tidak ikut audit karakter. Spasi tetap **wajib ada** di cmap.

Kategori **PASS** bila semua karakter OK; selain itu **FAIL** dan error `CHARSET_<ID>` mencantumkan karakter MISSING dan EMPTY terpisah.

Pemindaian seluruh glyph ber-unicode untuk glyph kosong (di luar karakter wajib) → warning `GLYPH_EMPTY_SCAN`.

## 5. Fitur OpenType

- Kumpulkan tag fitur dari `GSUB` dan `GPOS` (plus tabel `kern` lama) beserta tabel asalnya dan script yang didukung.
- Label dari `trackedFeatures` di `glyphStandards.json`; `ssNN` → "Stylistic Set N", `cvNN` → "Character Variant N".
- Sorotan di UI: `liga`, `calt`, `ss01`, `kern`, `swsh`, `salt`, `dlig`.
- Tidak ada kerning sama sekali → warning `NO_KERNING`. `liga`/`calt` absen → info (bukan error; banyak font display memang tidak memerlukannya).

### Pair check (kerning)
Preset: `AV`, `To`, `WA`, `LT`, `yo`, `"A"`, `Ty`, `Va`, `P.`, `r,`. Nilai kerning dihitung resolver sendiri dari lookup GPOS `kern` type 2 (format 1 & 2) atau tabel `kern` lama. Bila kerning memakai lookup yang tidak terbaca `opentype.js` (mis. GPOS Extension type 9), nilai = `null` dan `pair_kerning.unreadable_lookups = true` — **jangan** laporkan 0. Pratinjau visual memakai shaping browser sehingga tetap akurat.

## 6. Status keseluruhan

- **FAIL** bila ada satu saja catatan level `error` (karakter wajib, UPM, metrik inti, family kosong, parse gagal).
- **PASS** bila tidak ada error; warning & info tetap ditampilkan.
- Dampak ke pipeline: FAIL → `stage_status = NEEDS_FIX` + `QC_ALERT` di Shared Notes. PASS → `DRAFT`/`NEEDS_FIX` naik ke `QC_PASSED`; `READY_FOR_MARKETING`/`PUBLISHED` tidak diturunkan otomatis.

## 7. Pelaporan

- Tampilkan karakter beserta Unicode-nya (`A — U+0041`); spasi ditampilkan `␠`.
- Pesan error menjelaskan *apa* yang salah dan *apa* yang bisa dilakukan pengguna.
- `summary` (kecil, disimpan di `font_releases_and_xray.xray_report`) dipisah dari `glyphs` (path SVG, berat, hanya di memori sesi; maks 1500 glyph).

## 8. Checklist saat mengubah kode audit

- [ ] Karakter/fitur baru ditambahkan ke `glyphStandards.json`, bukan di-hardcode di komponen.
- [ ] Pengecualian whitespace tetap berlaku.
- [ ] Error dibungkus `FontParseError` dengan `code` yang konsisten.
- [ ] `XRAY_ENGINE_VERSION` dinaikkan bila hasil berubah.
- [ ] Uji minimal: satu TTF, satu OTF (CFF), satu WOFF2, satu file non-font, satu font dengan karakter wajib hilang.
