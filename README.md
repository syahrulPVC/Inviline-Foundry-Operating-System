# Inviline App — Foundry Operating System

Control room lokal untuk lini produksi font Inviline: katalog, Lab Inspector + X-Ray font,
release log, marketing kit, dan catatan serah-terima. **Fase 1** — berjalan sepenuhnya di
browser (localhost), dengan data & logika terpisah dari UI agar siap dimigrasikan ke
database tim dan worker otomatis.

## Menjalankan

```bash
nvm use            # Node 26 (.nvmrc); Node ≥ 22.12 juga berjalan
npm install
npm run dev        # http://localhost:5173
```

```bash
npm run build      # build produksi ke dist/
npm run preview    # sajikan dist/ di http://localhost:4173
npm run check:i18n # pastikan semua kunci teks ada di Bahasa Indonesia & English
```

## Login admin

Tanpa sesi aktif, aplikasi menampilkan layar **Cover & Login Admin** dan semua rute internal
(`#/catalog`, `#/system`, …) dialihkan ke `#/login`; rute yang dibuka langsung dipulihkan setelah login.

| Variabel | Fungsi | Fallback (bila kosong) |
| --- | --- | --- |
| `VITE_ADMIN_EMAIL` | Email admin (username = bagian sebelum `@`, tidak peka huruf besar) | `admin@inviline.local` |
| `VITE_ADMIN_PASSWORD` | Password / passcode admin | `inviline-foundry` |

- **Lokal:** salin `.env.example` ke `.env.local`, isi, lalu jalankan ulang `npm run dev`.
- **Vercel:** Project → Settings → Environment Variables, isi kedua variabel, lalu redeploy.
- Kredensial fallback adalah kredensial demo publik (ditampilkan juga di panel *Bantuan login*);
  begitu kedua variabel diisi, panel bantuan tidak lagi menampilkan kredensial apa pun.
- Peran sesi (*Admin / Creative Director* atau *Production / QC Member*) dipilih saat login untuk
  simulasi sudut pandang tim; kredensialnya sama.
- Sesi disimpan di `localStorage` key `inviline.auth.session` oleh `src/services/authService.js` —
  terpisah dari data `inviline.v1.*`, tidak ikut backup JSON, dan bertahan saat reload sampai
  tombol **Keluar / Log out** di bagian bawah sidebar ditekan. 5 kali gagal → dikunci 30 detik.
- Ini gerbang sisi klien untuk Fase 1: variabel `VITE_*` ikut ter-bundle ke JavaScript, jadi
  bukan pengganti autentikasi server saat data pindah ke backend tim.

## Fitur utama

- **Bahasa ID / EN** — tombol di sidebar; mengganti seluruh label, navigasi, status, pesan X-Ray
  & error. Preferensi disimpan di `inviline.v1.__prefs` (ikut backup JSON, tidak terhapus saat reset).
- **Katalog family + style** — satu font = satu family dengan banyak style (Regular, Italic, Bold,
  Bold Italic, Light, Medium, SemiBold, Black, Outline, Condensed, Extended, Variable, custom).
  Style dideteksi otomatis dari name table, OS/2, head, post, dan fvar; hasilnya tampil setelah upload
  dan bisa di-override manual (deteksi asli tetap disimpan).
- **Lab Inspector** — tab Detail (edit semua field + hapus aman dengan konfirmasi kode), Style Family,
  Live Specimen, Waterfall, Metrik & Pasangan, Glyph & X-Ray (metadata lengkap: unique ID, trademark,
  lisensi + URL, manufacturer/designer + URL, tanggal head, fsType), Jadwal & Kanal.
- **Kalender Smart Foundry** — Target/Launch, QC Pass, Update, serta jadwal & tanggal tayang per kanal;
  status jadwal vs QC: Sudah rilis / Lewat jadwal / Terblokir QC / Berisiko (≤ 14 hari, QC belum lolos) /
  Sesuai jadwal.
- **Kategori font** — preset Display, Script, Grunge, Sans, Serif, Slab Serif, Brush, Handwritten,
  Blackletter, Monospace, Decorative, plus kategori kustom ("+ Kategori kustom…"). Nilai tersimpan
  memakai nama kanonik Inggris (stabil di backup JSON); label mengikuti bahasa aktif. Input dirapikan dan
  dicocokkan ke preset tanpa peduli huruf (`slab-serif` → `Slab Serif`), juga saat import backup.
- **Kanal per font** — preset Creative Market, Creative Fabrica, Gumroad, Envato Elements, MyFonts,
  Website Inviline (marketplace) dan Behance, Instagram, Pinterest (showcase), plus kanal custom;
  masing-masing punya status, tanggal jadwal/tayang, URL, SKU, catatan.
- **Kesiapan Rilis (Foundry Readiness & Command Overview)** — tersemat di bawah Ringkasan. Satu layar yang
  menggabungkan sinyal QC/X-Ray, Glyph Coverage Matrix, Release Bundle Checklist, Listing Vault, Cek
  Kanibalisasi, Trend Radar dan Royalty Ledger menjadi skor 0–100 per font (QC 25 · cakupan 20 · checklist 25 ·
  listing 20 · kanibalisasi 10), status *Siap Rilis / Perlu Perhatian / Dalam Produksi*, dan langkah berikutnya
  terurut keparahan. Filter status, pencarian cepat, dan urutan prioritas/skor. Hanya membaca data
  (`src/services/readinessService.js`).
- **Lompat cepat lintas modul** — tombol di Lab Inspector, kartu Katalog, dan baris Kesiapan Rilis membuka
  Coverage, Checklist, Listing, Kanibalisasi atau Ledger dengan font yang sama langsung terpilih/tersaring
  (`#/<modul>/<fontId>`), aman saat data modul masih kosong.
- **Paket data modul (JSON terpadu)** — Sistem › Backup & Data atau header Kesiapan Rilis: ekspor/impor
  override Coverage, Checklist, Listing, Ledger, Trend Radar dan tinjauan kanibalisasi dalam satu berkas
  (`kind: workspace-modules`). Impor divalidasi, dipratinjau per bagian, digabung (bukan ditimpa) dan melewati
  entri duplikat (`src/services/workspaceService.js`).

## Tema UI — Dark Metal

Token warna didefinisikan di `src/index.css` (`@theme`) dan dipakai sebagai utilitas Tailwind:

| Token | Peran |
|---|---|
| `forge` · `canvas` · `field` · `panel` · `panel-2` · `steel(-2..4)` | Lapisan permukaan gunmetal (gelap → terang) |
| `line-soft` · `line` · `line-strong` · `line-bright` | Border baja |
| `ink` · `ink-2` · `ink-3` · `ink-4` | Teks; semuanya ≥ 4.5:1 di atas `panel` |
| `chrome` / `chrome-hover` | Status aktif/terpilih (teks `forge` di atasnya) |
| `paper` | Pelat specimen terang untuk uji keterbacaan |
| `lime-400` | Aksen Inviline (CTA, indikator aktif, fokus keyboard) |

Status semantik memakai tint transparan (`bg-rose-500/10 text-rose-300`), tidak mengandalkan warna saja
(selalu ada label teks). Font UI dibundel lokal (`@fontsource-variable`): Space Grotesk (judul),
Inter (isi), JetBrains Mono (data/kode). Gaya dasar global: `cursor-pointer` untuk elemen interaktif,
transisi 180 ms, cincin fokus lime, `color-scheme: dark`, dan `prefers-reduced-motion` dihormati.

## Struktur

```
.claude/skills/font-qc-audit/SKILL.md  Aturan teknis QC font (sumber kebenaran X-Ray)
src/
  data/
    schema.js              Skema 6 entitas (= tabel di DB tim nanti) + enum status, SCHEMA_VERSION
    migrations.js          Migrasi data lama (v1 → v2: styles, schedule, channels)
    glyphStandards.json    Karakter wajib/informasional, fitur OT, preset kerning, batas
    styleStandards.json    Nama weight/width, kata kunci slope & dekorasi, style preset
    categories.js          Kategori preset/kustom: normalisasi, label i18n, tebakan dari nama
    channelPresets.js      Preset kanal marketplace & showcase + status kanal
    seedFonts.js           7 font contoh INV-001…INV-007 + style, jadwal, kanal, rilis & catatan
  services/
    storageService.js      CRUD seragam + subscribe + Export/Import backup JSON (adapter localStorage)
    fontBinaryStore.js     File font asli di IndexedDB (siap diganti object storage)
    xrayClient.js          Menjalankan X-Ray di Web Worker (fallback main thread)
    catalogService.js      Tambah/edit/hapus font, style, kanal, jadwal (dengan validasi & kode error)
    fontPipeline.js        Upload → job → X-Ray → cocokkan family/style → release log → stage → alert QC
    fontRuntime.js         FontFace + glyph hasil X-Ray per style untuk sesi UI
    readinessService.js    Skor & langkah kesiapan rilis lintas modul (hanya baca)
    workspaceService.js    Ekspor/impor paket JSON data modul (validasi + gabung tanpa duplikat)
    foundryDefs.js         Konstanta murni readiness/lompat cepat/paket (dipakai check-i18n)
    authService.js         Login admin (kredensial env + fallback), sesi localStorage terpisah, logout
  workers/
    fontXrayWorker.js      X-Ray deterministik (opentype.js + woff2 decompress); Web Worker & modul Node
  i18n/
    index.jsx              I18nProvider, useI18n() — t(), tNote(), tError(), format tanggal per bahasa
    messages.js            Kamus id & en
  utils/
    techFacts.js           Fakta teknis marketing dari ringkasan X-Ray
    schedule.js            Status jadwal vs QC + event kalender
  hooks/useStore.js        useEntity(), useStyleRuntime()
  hooks/useAuth.js         useSession()
  components/
    ui.jsx, Toaster.jsx, Dialog.jsx, CategorySelect.jsx, UploadXrayButton.jsx, StyleForm.jsx, StyleReviewDialog.jsx, SmartCalendar.jsx
    auth/                  AdminLoginGate (layar Cover & Login Admin + pengalihan rute)
    catalog/               AddFontDialog, DeleteFontDialog
    inspector/             FontInspector, DetailsPanel, StylesPanel, SpecimenPanel, WaterfallPanel,
                           MetricsPanel, GlyphAuditPanel, SchedulePanel
  modules/                 ControlRoom, ReadinessOverview, FontCatalog, TrackingLog, MarketingKit, SharedNotes, …
scripts/check-i18n.mjs     Verifikasi kelengkapan kamus
```

## Entitas data

`fonts`, `font_releases_and_xray`, `marketing_kits`, `market_metrics_monthly`,
`handover_notes`, `jobs` — semua record berbentuk `{ id, created_at, updated_at, ...fields }`
(lihat `src/data/schema.js`). Backup JSON (`sidebar → Export backup JSON`) memuat semua entitas
dan bisa di-import kembali. File biner font tidak ikut backup JSON — unggah ulang bila pindah mesin.

**Skema v2.** `fonts` kini memuat `styles[]` (nama, weight, width, italic, tag, file, hasil `detected`,
`source` AUTO/MANUAL), `schedule { target_launch_date, qc_pass_date, update_date }`, dan `channels[]`
(preset/custom, status, tanggal jadwal & tayang, URL, SKU, catatan). Data localStorage lama dan backup
JSON v1 dimigrasikan otomatis saat aplikasi dibuka / saat import (`src/data/migrations.js`);
file font yang sudah tersimpan tetap terhubung sebagai style pertama.

## Migrasi ke fase berikutnya

- **DB tim**: implementasikan adapter `{ read, write, remove }` lalu `storage.useAdapter(...)`,
  atau ganti isi `storageService` dengan panggilan API — UI tidak perlu diubah.
- **Worker otomatis**: `runFontXray(buffer, fileName)` di `src/workers/fontXrayWorker.js`
  bisa diimpor langsung di Node; entitas `jobs` sudah mencatat status QUEUED/RUNNING/DONE/FAILED.
- **Fase 2** CSV analytics → `market_metrics_monthly`; **Fase 3** generator copy AI → `marketing_kits.copy_drafts`.
