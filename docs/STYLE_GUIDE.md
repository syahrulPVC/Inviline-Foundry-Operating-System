# Panduan UI — Monochrome Dark Metal

Sumber token: `src/styles/tokens.css`. Popup `<select>`: `src/styles/select.css`. Uji: `npm run check:contrast`
(`node scripts/check-contrast.mjs --list` menampilkan semua rasio).

## Permukaan (belakang → depan)

| Token | Untuk |
| --- | --- |
| `void` / `canvas` | Latar halaman |
| `field` | Input, select, daftar dropdown, sel data |
| `panel` | Kartu, dialog |
| `panel-2` | Hover baris, footer dialog |
| `steel` | Chip, tombol sekunder |
| `steel-2` | Item terpilih / aktif |

## Teks & garis

| Token | Untuk | Kontras minimum |
| --- | --- | --- |
| `ink` | Judul, nilai, isi input | 7:1 sampai `panel-2` |
| `ink-2` | Label, isi paragraf | 7:1 sampai `panel-2` |
| `ink-3` | Subjudul, teks bantuan | 7:1 sampai `panel-2` |
| `ink-4` | Metadata, placeholder | 4.5:1 sampai `steel-2` |
| `steel-4` | Ikon dekoratif, bukan teks | 3:1 |
| `forge` | Teks di atas isian putih (`ink`, `chrome`, `lime-*`) | 4.5:1 |
| `line-control` | Tepi input & select | 3:1 |
| `line`, `line-soft`, `line-strong` | Pemisah dekoratif | — |

- Jangan meredupkan teks dengan `opacity` di bawah 75%; pakai `ink-3` / `ink-4`.
- Status dibedakan lewat **bentuk** (`BADGE` di `src/components/ui.jsx`), bukan warna.

## Fokus & dropdown

- Fokus keyboard: outline 2px `focus` dari `src/index.css`. Jangan menambah `focus:outline-none` tanpa pengganti.
- `fieldCls` (form setoran) dan `inputCls` (dialog) adalah gaya input bersama.
- Field form dengan teks bantuan di bawahnya → `FieldSelect.jsx`. Daftarnya mendorong isi ke bawah.
- Filter toolbar → `<select>` biasa. Chromium 135+ memakai popup monokrom; browser lain memakai popup sistem versi gelap,
  dan warna sorotnya ditentukan sistem operasi.
- Efek berat mengikuti `data-fx` / `data-motion` di `<html>` (Mode Hemat, `prefers-reduced-motion`).

## Referensi teknis / Technical reference

| Istilah / Term | Indonesia | English |
| --- | --- | --- |
| Pembaca Glyph / Glyph Reader | Membaca sketch di browser, tanpa mengunggah | Reads sketches in the browser, no upload |
| Artboard | Satu glyph per artboard, atau satu lembar berisi semua glyph | One glyph per artboard, or one sheet with every glyph |
| Lembar glyph / Glyph sheet | ≥ 20 glyph terpisah, dengan label bagian berupa teks | ≥ 20 separate glyphs, with section labels as live text |
| File | `.ai` (kompatibel PDF), `.svg`, `.png` (satu glyph), `.txt` (nama); maks. 50 MB | `.ai` (PDF compatible), `.svg`, `.png` (one glyph), `.txt` (names); 50 MB max |
| Tier | Lite → Standard → Pro → Extended, menurut jumlah glyph di Guidelines | Lite → Standard → Pro → Extended, by the glyph counts in Guidelines |
| `BELOW_MIN` | Jumlah glyph di bawah batas Lite | Glyph count is below the Lite minimum |
| `TIER_UPGRADE_BLOCKED_MISSING_SET` | Tier ditahan: set penentu belum lengkap | Tier held back: a gating set is incomplete |
| Set penentu / Gating sets | `latin1_supplement`, `latin_extended`, `calt_or_ss` | same |

| Glyph | Nama ekspor / Export name |
| --- | --- |
| Beraksen / Accented | `Aacute`, `uni00C1` |
| Ligatur / Ligature | `f_i` |
| Alternates | `a.alt` |
| Stylistic set | `a.ss01` … `a.ss99` |
| Contextual | `a.calt` |
| Swash | `a.swsh` |

Hanya `.calt` dan `.ss01`–`.ss99` yang memenuhi `calt_or_ss`. / Only `.calt` and `.ss01`–`.ss99` satisfy `calt_or_ss`.
Definisi set / Set definitions: `src/services/sketchDefs.js`.
