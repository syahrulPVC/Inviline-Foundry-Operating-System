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

## Login & peran akses (Admin vs Tim)

Tanpa sesi aktif, aplikasi menampilkan layar **Cover & Login** dan semua rute internal
(`#/catalog`, `#/system`, …) dialihkan ke `#/login`; rute yang dibuka langsung dipulihkan setelah login.
Form login punya dua jenis akun dengan **kredensial terpisah** — peran sesi ditentukan oleh akun
yang cocok, bukan dipilih bebas:

| Akun | Variabel | Fallback lokal (bila pasangan kosong) |
| --- | --- | --- |
| **Khusus Admin** (`role: "admin"`) | `VITE_ADMIN_EMAIL`, `VITE_ADMIN_PASSWORD` | `admin@inviline.local` / `inviline-foundry` |
| **Khusus Tim** (`role: "team"`) | `VITE_TEAM_EMAIL`, `VITE_TEAM_PASSWORD` | `team@inviline.local` / `inviline-team` |

- Username = bagian sebelum `@` (tidak peka huruf besar). Kredensial dicocokkan **hanya** dengan
  akun pada tab yang dipilih; bila kredensial ternyata milik akun lain, form menawarkan pindah tab.
- Email admin & tim wajib berbeda — bila sama, akun tim dinonaktifkan (tidak bisa masuk dengan hak admin).
- **Lokal:** salin `.env.example` ke `.env.local`, isi, lalu jalankan ulang `npm run dev`.
- **Vercel:** Project → Settings → Environment Variables, isi variabelnya, lalu redeploy.
- Kredensial (env maupun fallback lokal) **tidak pernah** ditampilkan di layar login, panel bantuan,
  maupun pesan error. Fallback lokal hanya untuk pengembangan — isi variabel env di deployment.
- Panel **Bantuan login · Hubungi admin** memandu pengguna menghubungi admin (permintaan akses,
  kendala login, buat/perbarui akun tim) dan menyiapkan pesan permintaan tanpa password.
  Kontak opsional: `VITE_ADMIN_CONTACT_NAME`, `VITE_ADMIN_CONTACT_EMAIL` (tombol `mailto:`),
  `VITE_ADMIN_CONTACT_URL` (tautan https kanal internal). Kosong → teks default netral.
  Email kontak yang sama dengan email login akun mana pun diabaikan.

**Hak akses** (`src/services/accessPolicy.js`):

| | Admin | Tim |
| --- | --- | --- |
| Ringkasan, Kesiapan Rilis, Katalog/Lab, Polisi Font, Catatan, Rilis, Cakupan Glyph, Checklist, Kanibalisasi, Jadwal, Kanal, Listing, Trend | ✅ | ✅ |
| Sistem › Pengaturan bahasa & Pintasan (preferensi pribadi) | ✅ | ✅ |
| **Ledger Lisensi & Royalti** (`#/ledger`) | ✅ | ⛔ |
| **Sistem › Backup & Data** (`#/system`, `#/system/-/backup`) | ✅ | ⛔ |
| Sistem › Import / Export CSV — Katalog, Style, Kanal, Listing, Rilis (tambah/update, tanpa hapus) | ✅ | ✅ |
| Import / Export CSV Lisensi & Royalti (Ledger) | ✅ | ⛔ |
| Reset data, export/import backup JSON, export/import paket modul | ✅ | ⛔ |

- Rute khusus admin yang dibuka akun Tim (sidebar, tautan, atau hash langsung) menampilkan layar
  **Admin Access Required** dengan tombol kembali ke modul kerja tim atau *Keluar / Ganti Akun*.
- Item sidebar khusus admin tampil bergembok; menu `…` dan tombol paket modul di Kesiapan Rilis
  disembunyikan/dinonaktifkan untuk Tim, dan aksi data dicek ulang terhadap peran saat dipanggil.
- Badge peran (`Admin` / `Tim`) dan tombol **Keluar / Ganti Akun** ada di bagian bawah sidebar.
- Sesi (`{ email, role, signedInAt }`) disimpan di `localStorage` key `inviline.auth.session` oleh
  `src/services/authService.js` — terpisah dari data `inviline.v1.*`, tidak ikut backup JSON, bertahan
  saat reload, dan hanya sah bila email-nya masih milik akun peran tersebut. 5 kali gagal → dikunci 30 detik.
- Ini gerbang sisi klien untuk Fase 1: variabel `VITE_*` ikut ter-bundle ke JavaScript, jadi
  bukan pengganti autentikasi server saat data pindah ke backend tim.

## Cloud Storage (Supabase) & fallback lokal

Opsional. Isi `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` dan (opsional) `VITE_SUPABASE_BUCKET`
(default `inviline-foundry`) di `.env.local` / Vercel. Hanya **anon/publishable key** — kunci
`service_role` / `sb_secret_…` ditolak oleh `src/lib/supabase.js` dan tidak pernah dipakai di frontend.

| Status | Kapan | Penyimpanan |
| --- | --- | --- |
| `Cloud Storage: Supabase Connected` | URL + anon key valid | Snapshot `workspace/state.json`, file font `fonts/<fontId>/<styleId>/…`, aset rilis `releases/<fontId>/…`, backup `backups/…` |
| `Cloud Storage: Local Fallback` | env kosong / tidak valid | localStorage (data) + IndexedDB (file font & aset rilis) — perilaku lama |

- **Storage & Sync** (Sistem › Pengaturan untuk semua peran, Sistem › Backup & Data untuk Admin; badge di
  bawah sidebar): backend aktif, bucket, sync/pull terakhir, snapshot cloud, **Sync Now**,
  **Pull from Cloud** (gabung), **Pull & Timpa Lokal**, auto-sync, dan backup cloud.
- Upload & X-Ray font menyalin file ke `fonts/…` di latar belakang; perangkat lain yang IndexedDB-nya kosong
  mengambil file dari cloud saat specimen/X-Ray dibuka. Checklist Rilis punya kartu **File rilis** per font.
- Bila kuota localStorage (5–10 MB) penuh, perubahan disimpan di memori sesi dan panel memberi peringatan —
  jalankan *Sync Now* agar tersimpan di Supabase.

**Hak akses** (`canStorage` di `src/lib/foundryStorage.js`, dicek di UI dan di setiap fungsi service):

| Aksi | Admin | Tim |
| --- | --- | --- |
| Baca / unduh semua file, Pull from Cloud (gabung) | ✓ | ✓ |
| Upload file font produksi/QC (`fonts/`, boleh timpa) | ✓ | ✓ |
| Upload spesimen/aset rilis (`releases/`) | ✓ | ✓ (tanpa timpa) |
| Sync Now (timpa snapshot), Pull & Timpa Lokal, backup cloud & restore | ✓ | ✗ |
| Hapus file font / purge arsip rilis / hapus backup | ✓ | ✗ |

Setup bucket: buat bucket **privat** lalu jalankan `supabase/storage-policies.sql` di SQL Editor.
Catatan: login Admin/Tim masih gerbang sisi klien dan semua request memakai anon key, jadi guard peran di atas
adalah guard aplikasi; RLS di file SQL membatasi apa yang boleh dilakukan anon key (mis. snapshot & backup
tidak bisa dihapus). Pemisahan peran yang kuat di server memerlukan Supabase Auth dengan klaim peran.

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

## Import / Export CSV terstruktur

**Sistem › Import / Export CSV** (`#/system/-/csv`, juga di sidebar board Sistem). Pilih tipe data, lalu
**Export CSV**, **Download Template CSV** (header saja), atau **Import** dengan pratinjau.
Logika di `src/services/csvService.js` (definisi kolom: `src/services/csvDefs.js`, parser/penulis: `src/lib/csv.js`).

| Tipe data | Satu baris = | Kunci pencocokan | Akses |
| --- | --- | --- | --- |
| Katalog Font | satu family | `font_id` → `tracking_code` | Admin & Tim |
| Style Family | satu style | font + `style_id` → `style_name` | Admin & Tim |
| Kanal Marketplace | satu kanal per font | font + `channel_id` → `preset_key` → `channel_name` | Admin & Tim |
| Metadata & Listing | master copy listing per font | font | Admin & Tim |
| Rilis & QC Log | satu entri log | `release_id` (baru: font + `version`) | Admin & Tim |
| Lisensi Khusus | satu lisensi | `license_id` → `contract_ref` | Admin saja (hak Ledger) |
| Royalti | satu royalti | `royalty_id` → `period` + `channel` | Admin saja (hak Ledger) |

- **Format ekspor:** UTF-8 dengan BOM (`\uFEFF`), pemisah koma, CRLF, escaping RFC 4180 (kutip ganda digandakan;
  sel berisi koma/kutip/baris baru dikutip). Nilai ganda (tag, mood, bullet, cakupan lisensi) dipisah ` | `;
  `|` literal ditulis `\|`. Sel teks yang diawali `= + - @` diberi awalan `'` (anti formula injection) dan
  dibuang lagi saat impor. Font ditaut lewat `font_id` dan/atau `tracking_code`.
- **Impor:** parser mendukung sel ber-kutip & multiline, BOM, CRLF/LF, dan pemisah `,` / `;` / TAB (deteksi otomatis
  — Excel lokal Indonesia menyimpan `;`). Header tidak peka huruf besar; kolom tak dikenal & baca-saja diabaikan
  (ditampilkan di pratinjau); header yang lebih cocok ke tipe data lain memunculkan saran *Ganti tipe data*.
  Batas 5 MB / 5.000 baris.
- **Pratinjau:** jumlah baris, valid, baru, update, dilewati/sama, error + alasan per baris (nomor baris fisik) dan
  field yang berubah. Tidak ada yang disimpan sebelum *Terapkan*; baris error dilewati, baris lain tetap diterapkan.
- **Mode aman:** *Tambah & update* (default), *Hanya tambah baru*, *Hanya update*. Impor **tidak pernah menghapus**
  record; kolom yang tidak ada di file tidak diubah. Sel kosong: *Abaikan* (default, nilai lama tetap) atau
  *Kosongkan field* (hanya field opsional). Perubahan style lewat CSV ditandai `source: MANUAL` (deteksi X-Ray tetap
  di `detected`); ganti `tracking_code` ikut memperbarui log rilis; entri log rilis baru ber-`source: CSV`.
- **Penyimpanan & sync:** impor dihitung ulang terhadap data terbaru lalu tiap entitas yang berubah ditulis sekali
  lewat `storage.replaceAll` — UI langsung ter-update, **Auto-sync** mengirim snapshot ke Supabase Storage (admin),
  atau jalankan **Sync Now**; tanpa Supabase data tersimpan di fallback lokal seperti biasa.
- **Hak akses:** dicek di UI dan ulang di service (`canCsv`). Tim boleh ekspor/impor dataset kerja (setara edit manual
  di modulnya, tanpa hapus); dataset Ledger terkunci untuk Tim.

## Tema UI — Hologram / Spatial HUD

Konsep: **meja proyeksi foundry**. Permukaan adalah kaca gelap yang melayang di atas ruang void,
tepi panel digambar dengan hairline cyan seperti garis panduan metrik font, dan lime Inviline tetap
menjadi sinyal tunggal untuk aksi & status aktif. Token didefinisikan di `src/index.css` (`@theme`);
nama token lama dipertahankan sehingga semua modul berganti material tanpa diubah.

| Token | Peran |
|---|---|
| `void` · `forge` | Ruang latar & warna pekat (juga teks di atas lime/krom) |
| `canvas` · `field` · `panel` · `panel-2` · `steel(-2..4)` | Kaca gelap transparan (alpha `--glass-a`) |
| `panel-solid` | Permukaan pekat (popup `<select>`, toast) |
| `line-soft` · `line` · `line-strong` · `line-bright` · `neon` | Hairline cyan |
| `ink` · `ink-2` · `ink-3` · `ink-4` | Teks fosfor; semuanya ≥ 4.5:1 di atas `panel` |
| `chrome` / `chrome-hover` | Cahaya proyeksi untuk status aktif / tombol utama |
| `paper` | Pelat specimen terang untuk uji keterbacaan |
| `lime-400` | Aksen Inviline (CTA, baseline, indikator aktif, fokus keyboard) |

**Lapisan hologram** (`src/components/holo/`):

- `HoloBackdrop` + `holoScene.js` — kanvas Three.js fixed di belakang UI (`pointer-events: none`,
  `aria-hidden`), dimuat dinamis sebagai chunk terpisah. Isinya kandang metrik glyph (ascender,
  cap-height, x-height, baseline lime, descender — diukur dari Space Grotesk) dengan glyph hologram,
  plus partikel bercahaya yang bergeser mengikuti pointer & scroll. Intensitas penuh di layar login,
  diredupkan di belakang workspace. Pause saat tab tersembunyi; DPR & jumlah partikel dibatasi di
  perangkat rendah.
- `HoloProvider` — preferensi `holo_mode` (Sistem › Pengaturan, ikut backup JSON) + deteksi WebGL 2,
  hemat daya (Save-Data, `prefers-reduced-data`, baterai ≤ 20% tanpa charger, perangkat sangat rendah)
  dan `prefers-reduced-motion`. Ditulis ke `<html data-fx="holo|lite" data-motion="full|reduced">`.
- `useHoloMotion` — GSAP + ScrollTrigger (scroller = `<main>`): header modul "menyala" seperti proyeksi,
  panel termaterialisasi, panel di bawah lipatan muncul saat di-scroll. Hanya opacity/transform/filter
  (elemen tetap fokusable), `clearProps` di akhir, `gsap.context().revert()` saat tampilan berganti.
- CSS `.metal-panel`: kaca buram, tanda potong di sudut, scanline halus, dan saat hover pita pindai +
  distorsi SVG (`#holo-warp`) — semuanya di lapisan di bawah teks sehingga data tetap tajam.

Fallback: tanpa WebGL 2 → latar statis CSS; hemat daya atau sakelar off → mode `lite` (panel pekat
tanpa blur, tanpa animasi, tanpa kanvas). Status semantik tetap memakai tint transparan dengan label teks.
Font UI dibundel lokal (`@fontsource-variable`): Space Grotesk (judul), Inter (isi), JetBrains Mono (data/kode).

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
    authService.js         Login akun Admin & Tim terpisah (env + fallback), sesi localStorage, logout
    accessPolicy.js        Hak akses per peran (rute & aksi khusus admin)
  lib/
    supabase.js            Klien Supabase (lazy) dari env VITE_SUPABASE_*; tolak kunci service_role
    foundryStorage.js      Snapshot workspace, aset font/rilis/backup, guard Admin vs Tim, fallback IndexedDB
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
    storage/               StorageSync (badge status, panel Storage & Sync, kartu File rilis)
    auth/                  AdminLoginGate (Cover & Login + pengalihan rute), AdminAccessRequired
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
dan bisa di-import kembali. File biner font tidak ikut backup JSON — unggah ulang bila pindah mesin,
atau aktifkan Supabase Storage agar file font diambil otomatis dari cloud.

**Mulai dari kondisi bersih.** Tidak ada data contoh/seed: workspace baru selalu terbuka dengan
`0 font`, `0 alert`, `0 tren`, `0 ledger`. Tombol *Reset workspace* (khusus Admin) mengosongkan
seluruh data lokal & file font tersimpan tanpa mengisi ulang data contoh. Workspace lama yang
pernah terisi data contoh tidak dihapus otomatis — gunakan *Reset workspace* untuk mengosongkannya.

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
