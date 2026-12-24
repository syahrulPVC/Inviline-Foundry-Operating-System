---
name: font-qc-audit
description: Aturan audit teknis font (OTF/TTF/WOFF2) untuk Inviline App — metadata, UPM, metrik vertikal (ascender, cap-height, x-height, baseline, descender), kelengkapan karakter wajib (A–Z, a–z, 0–9, tanda baca dasar), deteksi glyph kosong, dan deteksi fitur OpenType (liga, calt, ss01, kern, dst.). Gunakan saat menulis atau mengubah logika X-Ray/parser font, menambah karakter wajib, atau meninjau hasil QC font.
---

# Font QC Audit — Standar Teknis Inviline

Skill ini adalah sumber kebenaran untuk logika X-Ray font di Inviline App.
Kode yang menerapkannya:

- `src/data/styleStandards.json` — nama weight (100–900), width (usWidthClass 1–9), kata kunci slope, dekorasi (Outline, Inline, Shadow, …), daftar style preset, dan ambang mismatch weight (data, bukan kode).
- `src/data/glyphStandards.json` — karakter wajib, karakter informasional, daftar fitur OpenType yang dikenali, preset pasangan kerning, batas UPM, rasio usWin* & ukuran file (data, bukan kode).
- `src/workers/fontXrayWorker.js` — parsing (`opentype.js`), dekompresi WOFF2 (`woff2-encoder/decompress`), ekstraksi metadata/metrik/fitur, audit, dan status PASS/FAIL. Berjalan sebagai Web Worker di browser dan sebagai modul biasa di Node.
- `src/services/fontPipeline.js` — mencocokkan file ke family & style (§9), menyimpan hasil ke `font_releases_and_xray`, membuat `QC_ALERT` saat FAIL, memperbarui `stage_status` dan `schedule.qc_pass_date`.
- `src/services/catalogService.js` — operasi katalog (font, style, kanal, jadwal) beserta kode error validasi.

Jika aturan di sini berubah, perbarui file di atas dalam perubahan yang sama, dan naikkan `XRAY_ENGINE_VERSION` di worker.

## 0. Prinsip

- **Deterministik**: input byte yang sama → `summary` yang sama. Tidak ada waktu/acak di dalam laporan.
- **Tidak pernah crash ke UI**: semua kegagalan dibungkus `FontParseError { code, message, params }`.
- **Bebas bahasa**: setiap catatan berbentuk `{ level, code, message, params }`. UI menerjemahkan lewat `code` + `params` (kamus `src/i18n/messages.js`, kunci `xray.<CODE>` / `errors.<CODE>`); `message` (Bahasa Indonesia) hanya fallback untuk laporan lama. Kode baru **wajib** ditambahkan ke kedua bahasa — `npm run check:i18n` memeriksanya.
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
| Weight/Width class, fsSelection, fsType, italic angle, sumbu variable | `OS/2`, `head.macStyle`, `post`, `fvar` |
| Unique ID | nameID 3 |
| Copyright / Trademark | nameID 0 / 7 |
| Manufacturer / Designer (+ URL) | nameID 8 / 9 (URL: nameID 11 / 12) |
| License Description / License URL | nameID 13 / 14 |
| Vendor ID | `OS/2.achVendID` |
| Created / Modified | `head.created` / `head.modified` (detik sejak 1904 → ISO 8601 UTC) |
| Font revision | `head.fontRevision` |

`fsType` juga diuraikan menjadi `fs_type_flags`: `INSTALLABLE` (0), `RESTRICTED` (0x0002), `PREVIEW_PRINT` (0x0004), `EDITABLE` (0x0008), `NO_SUBSETTING` (0x0100), `BITMAP_ONLY` (0x0200).

Aturan:
- Field kosong ditampilkan `—`, bukan disembunyikan.
- Font Family kosong → **error** `META_FAMILY_MISSING`. Version/PostScript kosong → warning.
- UPM di luar 16–16384 → **error** `UPM_INVALID`. UPM selain 1000/2048 → info.
- `fsType` bit Restricted (0x0002) → warning lisensi.
- nameID 13 **dan** 14 kosong → info `META_LICENSE_MISSING` (wajib dilengkapi sebelum rilis marketplace, tetapi tidak memengaruhi PASS/FAIL).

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
- `usWinAscent` atau `usWinDescent` > 2× UPM (`winMetricMaxRatio` di `glyphStandards.json`) → **error** `METRIC_WIN_HUGE`: Windows memakainya sebagai tinggi baris sehingga teks tidak terlihat.
- `usWinAscent` = 0, atau `usWinDescent` = 0 padahal glyph `p`/`g` turun di bawah baseline → warning `METRIC_WIN_ZERO`.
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

### Pemeriksaan ala MyFonts (engine `xray-1.3.1`)

Data: `foundryMinimum` & `sideBearing` di `glyphStandards.json`; logika: `src/services/foundryCheck.js`; hasil: `summary.foundry`.

- Karakter minimum (186) yang MISSING/EMPTY, atau glyph-nya ada tetapi tanpa Unicode yang benar → warning `FOUNDRY_CHARSET`.
- Huruf simetris yang beda bantalan kiri/kanannya > `maxDelta` (3%) UPM, atau > `strictDelta` (0,8%) untuk H dan O → warning `SIDE_BEARING`. Font italic/oblique dilewati.
- `$ € ¥ £ ¢` belum lengkap → warning `FOUNDRY_CURRENCY`. a–z menunjuk glyph kapital yang sama → warning `FOUNDRY_DOUBLE_MAPPED`.
- Font non-Latin tanpa huruf Latin tidak dinilai dengan set Latin MyFonts (`CHARSET_*` tetap berlaku).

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
- [ ] Error dibungkus `FontParseError` dengan `code` (+ `params`) yang konsisten.
- [ ] Kode catatan/error baru punya terjemahan `xray.*` / `errors.*` di id & en (`npm run check:i18n`).
- [ ] `XRAY_ENGINE_VERSION` dinaikkan bila hasil berubah.
- [ ] Uji minimal: satu TTF, satu OTF (CFF), satu WOFF2, satu file non-font, satu font dengan karakter wajib hilang, satu font italic, satu font dengan subfamily custom/dekoratif.

## 9. Deteksi style (engine `xray-1.1.0`)

`detectStyle()` di worker menghasilkan `summary.style`:

```
{ name, classification, raw_subfamily, weight, weight_name, width, width_class,
  italic, oblique, decorations[], unknown_tokens[], custom, is_variable, axes[],
  named_instances[], confidence: 'high'|'medium'|'low', sources{} }
```

Sumber, berurutan: nameID 17 → 2 (subfamily), nameID 4 (full name, sisa setelah nama family), `OS/2.usWeightClass`, `OS/2.usWidthClass`, `OS/2.fsSelection` (bit 0 italic, bit 9 oblique), `head.macStyle` bit 1, `post.italicAngle`, dan `fvar`.

- **Klasifikasi** disusun dari data numerik: `<width ≠ Normal> <nama weight> <dekorasi> <Italic|Oblique>`, mis. `Condensed Black`, `Medium Outline`, `Bold Italic`. Weight 400 + kosong → `Regular`.
- **Nama tampilan** = subfamily desainer yang dibersihkan (`Regular Italic` → `Italic`), **kecuali**:
  - font variable (`fvar` ada) → `Variable` / `Variable Italic`;
  - subfamily kosong → klasifikasi;
  - subfamily hanya label RIBBI lemah (Regular/Italic/Bold/Bold Italic) yang bertentangan dengan OS/2 → klasifikasi.
- **Custom**: token yang tidak ada di `styleStandards.json` (mis. `Grunge Alt`) → `custom = true`, nama asli dipertahankan, token dicatat di `unknown_tokens`.
- **Peringatan** (level `warn`, tidak memengaruhi PASS/FAIL, menurunkan `confidence` ke `low`):
  - `STYLE_WEIGHT_MISMATCH` — weight dari nama vs `usWeightClass` selisih ≥ `mismatchWeightDelta` (150). Params: `name_weight`, `name_value`, `weight_class`.
  - `STYLE_ITALIC_MISMATCH` — nama menyebut Italic/Oblique tetapi bit italic tidak aktif.
  - `STYLE_ITALIC_MISMATCH_BIT` — bit italic aktif tetapi nama tidak menyebut Italic/Oblique.

### Pencocokan file → katalog (pipeline)

1. Family: target eksplisit (`targetFontId`), lalu `family_name`/`name` yang sama (case-insensitive); tidak ada → font baru dengan kode tracking berikutnya.
   Kategori font baru ditebak dari nama family/subfamily lewat `guessCategoryFromName()` di `src/data/categories.js` (Monospace, Blackletter, Slab Serif, Brush, Handwritten, Script, Grunge, Decorative, Sans, Serif, Display; default Sans). Kategori bukan bagian `summary` X-Ray, sehingga tidak memengaruhi PASS/FAIL maupun `XRAY_ENGINE_VERSION`.
2. Style: target eksplisit (`targetStyleId`) → PostScript name sama → nama style sama; tidak ada → style baru.
3. Style dengan `source = 'MANUAL'` (override pengguna) **tidak** diubah nama/atributnya oleh upload berikutnya; `detected` selalu diperbarui sehingga bisa dikembalikan ("Kembalikan ke hasil deteksi").
4. Saat **semua** style ber-file PASS dan `schedule.qc_pass_date` kosong → diisi tanggal hari ini.
5. Alert QC menyimpan `system: { kind: 'XRAY_FAIL', tracking_code, font_name, style_name, version, errors[{code, params, message}] }` agar bisa ditampilkan dalam bahasa aktif.
