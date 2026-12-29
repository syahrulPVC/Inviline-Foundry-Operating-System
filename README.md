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
npm run check:i18n     # pastikan semua kunci teks ada di Bahasa Indonesia & English
npm run check:contrast # rasio kontras token warna (WCAG AA); panduan: docs/STYLE_GUIDE.md
npm run check:security # matriks peran Admin vs Tim, RLS SQL ⇄ aplikasi, policy storage, kebocoran kunci
npm run check:realtime # uji mesin Real-Time Database dengan server Supabase tiruan
npm run check:copy     # uji endpoint generator copy AI (konteks, fallback, otorisasi) tanpa memanggil API
npm run check:alerts   # uji deduplikasi alert QC di Shared Notes
npm run check:fonts    # uji key/URL, validasi isi, koreksi metrik & deteksi salinan usang file font
npm run check:xray     # uji X-Ray usWinAscent/usWinDescent, karakter minimum & bantalan samping
npm run check:sketch   # uji Sketch Detector (nama glyph, set, tier/flag, artboard kosong)
npm run check:bulk     # uji isi massal katalog: kategori, mood, draf copy, urungkan
npm run check:bundle   # pastikan password tidak pernah masuk ke build produksi
npm run check          # semua pemeriksaan di atas + build
```

## Login & peran akses (Admin vs Tim)

Tanpa sesi aktif, aplikasi menampilkan layar **Cover & Login** dan semua rute internal
(`#/catalog`, `#/system`, …) dialihkan ke `#/login`; rute yang dibuka langsung dipulihkan setelah login.
Semua akun masuk lewat **Supabase Auth** (email + password). Password diperiksa di server dan tidak pernah ada di
kode, `VITE_*`, atau bundle. Peran tidak dipilih di form:

| Peran di `public.user_roles` | Peran aplikasi | `app_metadata.role` (akses data workspace) |
| --- | --- | --- |
| `admin` | Admin | `admin` |
| `creative_director`, `reviewer` | Tim + Review Setoran | `team` |
| `convert` | Convert: hanya File AI (lihat & unduh `.ai` setoran yang disetujui) | kosong |
| `font_designer` / tidak ada baris | Font Designer | kosong |

- **Menambah akun:** buat user di Supabase → Authentication, lalu:
  ```sql
  insert into public.user_roles (user_id, role) select id, 'creative_director' from auth.users where email = '<email>'
    on conflict (user_id) do update set role = excluded.role;
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || '{"role":"team"}' where email = '<email>'; -- Admin/Tim saja
  ```
- **Peran gagal dibaca** (jaringan/izin): dicoba ulang, lalu hanya modul designer yang terbuka dengan pemberitahuan
  dan tombol *Coba lagi*. Sesi yang sudah terbuka tetap bisa dipakai saat koneksi putus.
- **Pengembangan lokal:** tanpa Supabase, `npm run dev` menerima akun demo di `.env.example`. Build produksi tanpa
  Supabase tidak bisa dimasuki.
- **Versi baru:** tab yang masih menjalankan build lama menampilkan bilah *Versi baru tersedia* (`src/hooks/useAppUpdate.js`).
  Diperiksa tiap 10 menit dan saat tab dibuka lagi; halaman tidak dimuat ulang sendiri.
- **Variabel lama** `VITE_ADMIN_EMAIL`, `VITE_ADMIN_PASSWORD`, `VITE_TEAM_EMAIL`, `VITE_TEAM_PASSWORD` tidak dipakai lagi. Hapus dari Vercel;
  build juga membuang setiap `VITE_*PASSWORD*` (diuji `npm run check:bundle`).
- Panel **Bantuan login · Hubungi admin** menyiapkan pesan permintaan tanpa password. Kontak opsional:
  `VITE_ADMIN_CONTACT_NAME`, `VITE_ADMIN_CONTACT_EMAIL`, `VITE_ADMIN_CONTACT_URL`. Kontak ini tampil ke publik,
  jadi jangan isi dengan email login.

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
- Sesi (`{ source, email, userId, signedInAt }`, tanpa peran) disimpan di `localStorage` key `inviline.auth.session` —
  terpisah dari data `inviline.v1.*` dan tidak ikut backup JSON. Pembatasan percobaan login ditangani Supabase Auth.

## Setoran font designer & Sketch Detector v1

Akun `font_designer` hanya membuka empat modul: **Guidelines
Board**, **Pembaca Glyph**, **Setoran Saya**, **Hasil Deteksi**; rute lain dialihkan. `reviewer`, `creative_director`, dan `admin`
mendapat **Review Setoran**. Tahapnya `#/review/<id|->/queue|triage|decision|files`; tampilan dan aksinya sama untuk ketiga peran itu dan
hanya bergantung pada `user_roles`, bukan email.

- **Setup:** jalankan `supabase/designer-submissions-grants.sql` sekali, dan lagi setiap file itu berubah. Tanpa GRANT ini semua request ke tabel setoran ditolak.
- **File:** satu `.ai` (kompatibel PDF) atau SVG, berisi satu glyph per artboard **atau** satu lembar berisi semua glyph;
  PNG hanya satu glyph per file. SVG/PNG wajib bila `.ai` gagal dibaca. File font (`.otf`/`.ttf`/`.woff*`) ditolak —
  font final & revisinya tetap lewat Inspector.
- **Pembaca Glyph** (`#/reader`) terbuka untuk semua peran: detector yang sama, tanpa menyimpan file atau membuat setoran.
- **Lembar glyph:** satu SVG / halaman `.ai` dengan ≥ 20 glyph terpisah. Glyph dihitung per bagian berlabel (`UPPERCASE`,
  `LOWERCASE`, `NUMERIC`, …). Nama huruf besar / kecil / angka terisi bila bagiannya berisi tepat 26 / 26 / 10.
  Bagian `PUNCTUATION` dan `INTERNATIONAL` / `MULTILINGUAL` dibaca dari bentuk (`src/services/glyphReader.js`): tanda baca
  dibandingkan dengan font bawaan aplikasi, huruf beraksen dipecah menjadi huruf dasar lembar itu + aksen. Ini perkiraan —
  yang tidak cukup mirip dibiarkan tanpa nama, dan `.txt` (kiri ke kanan, lalu ke bawah) selalu menimpa hasilnya.
  Bagian `LIGATURE` dan `ALTERNATES` / `STYLISTIC SET n` / `SWASH` / `CONTEXTUAL` dibandingkan dengan huruf lembar itu
  sendiri, jadi A–Z a–z harus lengkap. Hasilnya `f_i` dan `a.alt` / `a.ss01` / `a.swsh` / `a.calt`. Hanya `.ss01`–`.ss99`
  dan `.calt` yang memenuhi set `calt_or_ss`. Label harus berupa teks, bukan outline.
- **Template berkotak:** satu kotak = satu glyph. Hanya kotak berisi yang dihitung; kotak kosong dilaporkan per bagian (`report.boxes`).
  Label kecil di bawah kotak dipakai sebagai nama. Baris yang gambarnya melewati garis kotak dibaca tanpa kotak.
- **Font acuan** dibawa aplikasi, jadi hasil bacaan bentuk tidak bergantung pada font sistem. Simbol yang tidak ada di font
  bawaan (`SYMBOL_CHARS`) diambil dari potongan Inter di `src/assets/glyph-reference/` (lisensi OFL).
- **Nama glyph** menentukan set karakter: nama ekspor (`Aacute`, `uni00C1`, `f_i`, `a.ss01`) atau `.txt` satu nama per
  baris sesuai urutan artboard / urutan baca lembar. Nama tidak dikenali → set dianggap kurang.
- **Tier:** jumlah artboard tidak kosong terhadap `font_guidelines_rules`. Di bawah `lite` → `BELOW_MIN` (tetap masuk
  `pending_approval`). `latin1_supplement` / `latin_extended` / `calt_or_ss` kurang → tier ditahan +
  `TIER_UPGRADE_BLOCKED_MISSING_SET`. Set wajib lain hanya dilaporkan. Isi set: `src/services/sketchDefs.js`.
- **Kelengkapan set:** karakter yang kurang didaftar per set, set penahan tier lebih dulu. Glyph beraksen, bentuk khusus & ligatur
  juga mendapat gambar acuan (Inter) + cara membentuk + nama ekspor. Dihitung dari laporan tersimpan (`src/services/glyphGuide.js`), jadi setoran lama ikut mendapatkannya.
- **Pemeriksaan ala MyFonts** (`src/services/foundryCheck.js`): kumpulan karakter minimum (186: tabel Monotype Foundry Platform hanya
  menampilkan 182; `†` dari laporan validatornya, `Á Ú Ž` disimpulkan karena terlewat di tabel) dan bantalan samping huruf simetris (beda kiri/kanan > 3% UPM, atau > 0,8% untuk H dan O; font miring dilewati). Juga mata uang, huruf kecil
  kosong / double-mapping, kesamaan karakter satu family (file yang diunggah bersama), font non-Latin, dan saran fitur. Tampil di
  laporan sketch (yang bisa dibaca dari karakter saja), di Inspector, dan di Pembaca Glyph yang juga menerima `.otf` / `.ttf` / `.woff2`. Set `myfonts_minimum` wajib di
  tier Standard (kecuali ikon) tetapi tidak menahan tier; PASS/FAIL juga tidak berubah. Ambang itu aturan aplikasi ini; MyFonts tidak menerbitkan rumusnya.
- **Opsi setoran:** edit nama / kategori / target tier, deteksi ulang, dan hapus permanen (baris, file semua versi, riwayat
  review). Designer: miliknya selama `draft` / `pending_approval` / `needs_revision`; Lead/Admin: semua kecuali `promoted`.
  Deteksi ulang tidak tersedia untuk setoran dengan banyak file artboard, karena nama file disederhanakan saat diunggah.
  Lead/Admin juga bisa mengembalikan keputusan ke antrean, mengoreksi catatan review miliknya, dan mengubah isi Guidelines.
- **Path:** `submissions/{designer_id}/{submission_id}/v{version_no}/`. Modul ini tidak menulis `fonts/` maupun `quarantine-hold/`.
- **Batasan v1:** deteksi berjalan di browser designer, jadi hasilnya bahan review, bukan bukti. `override_tier` disimpan
  terpisah dari hasil mesin; `approve` tidak otomatis membuat font di Katalog.

## Real-Time Database (Supabase PostgreSQL + Realtime) & fallback lokal

Opsional. Isi `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` dan (opsional) `VITE_SUPABASE_BUCKET`
(default `inviline-foundry`) di `.env.local` / Vercel. Hanya **anon/publishable key** — kunci
`service_role` / `sb_secret_…` ditolak oleh `src/lib/supabase.js` dan tidak pernah dipakai di frontend.

| Badge (bawah sidebar) | Kapan | Penyimpanan |
| --- | --- | --- |
| `Real-Time Database: Live` | URL + anon key valid, skema terpasang | Data workspace di tabel Postgres `foundry_*` (auto-save + update instan); file biner di bucket Storage |
| `Real-Time: Offline` | koneksi putus | Perubahan diantrekan di jurnal lokal, dikirim otomatis saat tersambung |
| `Real-Time: Perlu Setup` | tabel belum dibuat / peran database kosong | Tetap jalan dengan cache lokal; panel menjelaskan langkah perbaikan |
| `Penyimpanan: Fallback Lokal` | env kosong / tidak valid | localStorage (data) + IndexedDB (file font & aset rilis) — perilaku lama |

### Setup (sekali)

1. Supabase → SQL Editor: jalankan **`supabase/realtime-schema.sql`** (tabel terstruktur, RLS, publikasi
   `supabase_realtime` untuk semua tabel). Aman dijalankan ulang.
2. Buat bucket **privat** `inviline-foundry`, lalu jalankan **`supabase/storage-policies.sql`** (memakai
   `public.foundry_role()` dari langkah 1).
3. **Peran di server:** set `app_metadata.role` akun Admin/Tim seperti di *Login & peran akses*, lalu tutup akses tanpa login:
   ```sql
   update public.foundry_config set anon_role = 'none';
   ```

### Cara kerja (`src/lib/realtimeSync.js`)

- **Tabel** (`src/lib/realtimeSchema.js` memetakan record ⇄ baris): `foundry_fonts` (katalog + jadwal),
  `foundry_font_styles` (style family), `foundry_font_channels` (kanal marketplace), `foundry_marketing_kits`
  (marketing kit + listing), `foundry_releases` (rilis & QC/X-Ray), `foundry_licenses` & `foundry_royalties`
  (ledger), `foundry_market_metrics`, `foundry_handover_notes`, `foundry_jobs`, `foundry_workspace_settings`
  (Trend Radar & tinjauan kanibalisasi). Field non-standar disimpan di kolom `extra` (jsonb) sehingga tidak ada data hilang.
- **Auto-save:** setiap perubahan lokal dicatat di jurnal persisten lalu dikirim dengan debounce (700 ms, maks 4 dtk)
  — hanya baris yang benar-benar berubah. Tidak ada lagi *Sync Now* / *Pull*.
- **Real-time:** langganan Postgres Changes (INSERT/UPDATE/DELETE) semua tabel; perubahan perangkat lain langsung
  diterapkan tanpa reload. Echo tulisan sendiri diredam (`client_id`), event lama diabaikan (`server_updated_at`).
- **Field yang sedang diketik tidak ditimpa:** update remote untuk record yang sedang diedit ditunda, lalu digabung
  3 arah per field (field yang Anda ubah menang, field lain mengikuti perangkat lain).
- **Offline:** jurnal bertahan saat reload; saat tersambung lagi data direkonsiliasi (last-writer-wins per `updated_at`,
  penghapusan di perangkat lain dihormati).
- **Migrasi satu kali:** saat pertama tersambung, data localStorage lama di perangkat mana pun ikut dikirim; Admin
  juga menggabungkan snapshot lama `workspace/state.json` (hasil Sync Now versi sebelumnya). Tombol
  *Migrasi ulang snapshot lama* tersedia untuk Admin. Status migrasi tampil di panel.
- **Backup JSON & CSV tetap kompatibel:** export dari cache lokal (= isi database); import (backup, CSV, paket modul)
  ditulis ke cache lalu tersimpan otomatis ke database dan langsung muncul di perangkat lain.
- **Storage file biner** tetap di bucket: `fonts/<fontId>/<styleId>/…`, `releases/<fontId>/…`, `backups/…`.

**Hak akses** — aplikasi (`accessPolicy`, `canStorage`, cermin `canDb`) + server (RLS):

| Aksi | Admin | Tim |
| --- | --- | --- |
| Baca/tulis/hapus katalog, style, kanal, listing, rilis & QC, catatan, job (real-time) | ✓ | ✓ |
| Ledger lisensi & royalti (`foundry_licenses`, `foundry_royalties`) — baca & tulis | ✓ | ✗ |
| Hapus font yang masih punya catatan ledger | ✓ | ✗ (ditolak RLS, record dipulihkan) |
| Pengaturan workspace bersama (Trend Radar, tinjauan kanibalisasi) | ✓ | ✓ |
| Penanda & migrasi ulang snapshot lama | ✓ | ✗ |
| Upload file font (`fonts/`, boleh timpa) & aset rilis (`releases/`, tanpa timpa) | ✓ | ✓ |
| Backup cloud & restore, hapus file storage | ✓ | ✗ |

Perubahan yang ditolak RLS dikembalikan ke versi server dan dilaporkan di panel **Storage & Sync · Real-Time**
(Sistem › Pengaturan untuk semua peran, Sistem › Backup & Data untuk Admin; badge di bawah sidebar).

## Isi massal (Katalog)

Tombol **Isi massal** di `#/catalog` membuka mode pilih (klik kartu, Shift+klik untuk rentang, atau semua hasil filter):

- **Kategori & mood:** ganti kategori, tambah atau hapus mood. Filter mood *Belum ada mood* menampilkan yang tersisa.
- **Draf copy:** disusun lokal dari data katalog & X-Ray (tanpa API) ke `copy_drafts`. Bagian Listing Vault yang kosong bisa ikut
  diisi; tulisan yang sudah ada tidak ditimpa. Tagline dan pairing tetap diisi manual.
- Aksi terakhir bisa diurungkan selama mode pilih masih terbuka. Stage font tidak pernah diubah. Logika: `src/services/bulkService.js`.

## Generator Copy AI (Marketing Kit › Claude)

Tombol **Generate copy (Fase 3)** di `#/marketing` (Marketing Kit & Copy Hub) mengisi otomatis lima field:
judul listing marketplace (≤ 80 karakter), deskripsi produk (Creative Market / Etsy), caption Instagram + hashtag,
bullet *What's included*, dan alt text specimen.

- **Endpoint server:** `POST /api/generate-copy` — Vercel Function `api/generate-copy.js` (logika di
  `server/generateCopy.js`; saat `npm run dev`/`npm run preview` disajikan oleh middleware di `vite.config.js`).
  Memanggil Anthropic Messages API (`claude-opus-5-5`, structured output JSON) memakai
  `process.env.ANTHROPIC_API_KEY` **di server saja** — tidak ada kunci Anthropic di bundle browser
  (diperiksa oleh `npm run check:security`).
- **Konteks yang dikirim** (`buildCopyContext` di `src/services/copyGenerator.js`): fakta X-Ray (jumlah style & glyph,
  format OTF/TTF/WOFF2, outline, coverage, fitur OpenType seperti calt/kern/salt, dukungan bahasa, variable axes),
  style family, kategori, mood tags, deskripsi, serta info lisensi + Inviline.co. Server menyanitasi ulang input.
- **Fallback otomatis:** bila `ANTHROPIC_API_KEY` kosong, kunci ditolak, rate limit/timeout, model menolak, atau
  endpoint tidak terjangkau → generator terstruktur lokal. Badge panel: **Generated by Claude** vs **Fallback Draft**
  (beserta alasannya), plus notifikasi toast sukses/peringatan/error.
- **Penyimpanan:** setiap hasil disimpan sebagai entri baru di `marketing_kits.copy_drafts` (maks. 10, terbaru di depan:
  `{ id, created_at, source, model, reason, created_by, created_by_role, fields }`) lewat `storageService`, sehingga
  ikut auto-save lokal dan Supabase Realtime (`foundry_marketing_kits.copy_drafts jsonb`) untuk akun Admin maupun Tim.
- **Otorisasi (opsional):** bila browser punya sesi Supabase Auth, token-nya dikirim dan diverifikasi server.
  Set `COPY_API_REQUIRE_AUTH=true` agar endpoint hanya melayani user Supabase ber-`app_metadata.role` `admin`/`team`
  (disarankan untuk deployment publik agar kuota API tidak dipakai pihak lain).

**Variabel env (server, tanpa prefix `VITE_`):**

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Untuk mode Claude | Kunci dari Claude Console. Kosong → selalu Fallback Draft. |
| `COPY_API_REQUIRE_AUTH` | Opsional | `true` → wajib sesi Supabase Auth admin/team. |

- **Lokal:** tambahkan `ANTHROPIC_API_KEY=...` ke `.env` / `.env.local`, lalu jalankan ulang `npm run dev`.
- **Vercel:** Project → Settings → Environment Variables → tambah `ANTHROPIC_API_KEY` (Production, dan Preview bila perlu),
  lalu **redeploy** setelah perubahan di-merge ke `main` (env baru hanya terbaca oleh deployment berikutnya).
- Uji endpoint tanpa memanggil API: `npm run check:copy`.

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
  lewat `storage.replaceAll` — UI langsung ter-update dan Real-Time Database menyimpan baris yang berubah secara
  otomatis (langsung terlihat di perangkat lain); tanpa Supabase data tersimpan di fallback lokal seperti biasa.
- **Hak akses:** dicek di UI dan ulang di service (`canCsv`). Tim boleh ekspor/impor dataset kerja (setara edit manual
  di modulnya, tanpa hapus); dataset Ledger terkunci untuk Tim.

## Tema UI — Monochrome Dark Metal

Kanvas `#050505`/`#0A0A0A`, permukaan pekat `#141414`, hairline `rgba(255,255,255,0.12)`, teks putih/abu.
Token ada di `src/index.css` (`@theme`). Nama token lama dan palet Tailwind (`lime`, `emerald`, `rose`, …)
dipetakan ke abu-abu, jadi modul tidak perlu tahu temanya. Tailwind hanya memindai `src/`.

**Status dibedakan lewat bentuk, bukan warna** (`BADGE` di `src/components/ui.jsx`):

| Varian | Arti | Contoh |
|---|---|---|
| `solid` | Lolos | `PASS`, QC Lolos, Terbit, Disetujui |
| `dashed` | Kurang / perlu perhatian | `BELOW_MIN`, Perlu revisi, Berisiko |
| `frame` | Gagal / tertahan | `TIER_UPGRADE_BLOCKED_MISSING_SET`, `FAIL`, Ditahan internal |
| `outline` · `muted` | Berjalan · belum mulai | Menunggu approval · Draft |

**Efek** (`src/components/holo/`), semuanya `pointer-events: none`:

- `HoloProvider` — **Mode Hemat** (sidebar dan Sistem › Pengaturan; preferensi `holo_mode`, `false` = hemat), deteksi
  WebGL 2, hemat daya, dan `prefers-reduced-motion`. Ditulis ke `<html data-fx="holo|lite" data-motion="full|reduced">`.
- `DENSE_MODULES` — katalog, review, dan tabel audit selalu ringan: tanpa WebGL, reveal, spotlight, maupun cincin kursor.
  Kartu katalog datar (tanpa tilt) dan memakai `content-visibility: auto`.
- `MetalPointer` — spotlight di belakang UI dan cincin garis yang hilang di atas teks, kontrol, dan tabel. Kursor asli
  tidak pernah disembunyikan.
- `HoloBackdrop` + `holoScene.js` — latar Three.js (dimuat dinamis, pause saat tab tersembunyi).
- `useHoloMotion` — reveal GSAP (opacity + geser saja), dibersihkan saat tampilan berganti.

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
    storageService.js      CRUD seragam + subscribe + Export/Import backup JSON (cache localStorage + hook jurnal realtime)
    fontBinaryStore.js     File font asli di IndexedDB (siap diganti object storage)
    xrayClient.js          Menjalankan X-Ray di Web Worker (fallback main thread)
    catalogService.js      Tambah/edit/hapus font, style, kanal, jadwal (dengan validasi & kode error)
    fontPipeline.js        Upload → job → X-Ray → cocokkan family/style → release log → stage → alert QC
    fontRuntime.js         FontFace + glyph hasil X-Ray per style untuk sesi UI
    qcAlerts.js            Deduplikasi alert QC (font, style, rule) & pemotongan daftar Unicode
    readinessService.js    Skor & langkah kesiapan rilis lintas modul (hanya baca)
    workspaceService.js    Ekspor/impor paket JSON data modul (validasi + gabung tanpa duplikat)
    foundryDefs.js         Konstanta murni readiness/lompat cepat/paket (dipakai check-i18n)
    authService.js         Login akun Admin & Tim terpisah (env + fallback), sesi localStorage, logout
    accessPolicy.js        Hak akses per peran (rute & aksi khusus admin)
  lib/
    fontBinary.js          Key/URL file font, validasi isi, koreksi metrik usWin*, deteksi salinan usang
    supabase.js            Klien Supabase (lazy) dari env VITE_SUPABASE_*; tolak kunci service_role
    realtimeDefs.js        Nama tabel, status, kode error & cermin RLS (canDb) — konstanta murni
    realtimeSchema.js      Pemetaan record ⇄ baris tabel (pecah/susun font, merge 3 arah)
    realtimeSync.js        Mesin Real-Time Database: hidrasi, jurnal, auto-save, Postgres Changes, migrasi
    foundryStorage.js      Aset font/rilis/backup di Storage, guard Admin vs Tim, fallback IndexedDB
  workers/
    fontXrayWorker.js      X-Ray deterministik (opentype.js + woff2 decompress); Web Worker & modul Node
  i18n/
    index.jsx              I18nProvider, useI18n() — t(), tNote(), tError(), format tanggal per bahasa
    messages.js            Kamus id & en
  utils/
    techFacts.js           Fakta teknis marketing dari ringkasan X-Ray
    schedule.js            Status jadwal vs QC + event kalender
  hooks/useStore.js        useEntity(), useStyleRuntime()
  hooks/useCatalogFontFace.js  FontFace kartu katalog: lazy, cache, timeout 6 dtk, fallback & registry gagal
  hooks/useAuth.js         useSession()
  components/
    ui.jsx, Toaster.jsx, Dialog.jsx, CategorySelect.jsx, UploadXrayButton.jsx, StyleForm.jsx, StyleReviewDialog.jsx, SmartCalendar.jsx
    CatalogFontCard.jsx    Kartu /catalog dengan font asli + badge "OTS Fallback"
    storage/               StorageSync (badge status, panel Storage & Sync, kartu File rilis)
    auth/                  AdminLoginGate (Cover & Login + pengalihan rute), AdminAccessRequired
    catalog/               AddFontDialog, DeleteFontDialog
    inspector/             FontInspector, DetailsPanel, StylesPanel, SpecimenPanel, WaterfallPanel,
                           MetricsPanel, GlyphAuditPanel, SchedulePanel
  modules/                 ControlRoom, ReadinessOverview, FontCatalog, TrackingLog, MarketingKit, SharedNotes, …
scripts/check-i18n.mjs     Verifikasi kelengkapan kamus
scripts/check-security.mjs Matriks peran, RLS SQL ⇄ aplikasi, policy storage, kebocoran kunci
scripts/test-realtime.mjs  Uji mesin realtime dengan server Supabase tiruan
supabase/realtime-schema.sql  Tabel, RLS & publikasi realtime;  supabase/storage-policies.sql  policy bucket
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
