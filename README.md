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
```

## Struktur

```
.claude/skills/font-qc-audit/SKILL.md  Aturan teknis QC font (sumber kebenaran X-Ray)
src/
  data/
    schema.js              Skema 6 entitas (= tabel di DB tim nanti) + enum status
    glyphStandards.json    Karakter wajib/informasional, fitur OT, preset kerning, batas
    seedFonts.js           7 font contoh INV-001…INV-007 + rilis & catatan awal
  services/
    storageService.js      CRUD seragam + subscribe + Export/Import backup JSON (adapter localStorage)
    fontBinaryStore.js     File font asli di IndexedDB (siap diganti object storage)
    xrayClient.js          Menjalankan X-Ray di Web Worker (fallback main thread)
    fontPipeline.js        Upload → job → X-Ray → release log → stage → alert QC → marketing kit
    fontRuntime.js         FontFace + glyph hasil X-Ray untuk sesi UI
  workers/
    fontXrayWorker.js      X-Ray deterministik (opentype.js + woff2 decompress); Web Worker & modul Node
  utils/techFacts.js       Fakta teknis marketing dari ringkasan X-Ray
  hooks/useStore.js        useEntity(), useFontRuntime()
  components/
    ui.jsx, Toaster.jsx, UploadXrayButton.jsx
    inspector/             FontInspector, SpecimenPanel, WaterfallPanel, MetricsPanel, GlyphAuditPanel
  modules/                 ControlRoom, FontCatalog, TrackingLog, MarketingKit, SharedNotes
```

## Entitas data

`fonts`, `font_releases_and_xray`, `marketing_kits`, `market_metrics_monthly`,
`handover_notes`, `jobs` — semua record berbentuk `{ id, created_at, updated_at, ...fields }`
(lihat `src/data/schema.js`). Backup JSON (`sidebar → Export backup JSON`) memuat semua entitas
dan bisa di-import kembali. File biner font tidak ikut backup JSON — unggah ulang bila pindah mesin.

## Migrasi ke fase berikutnya

- **DB tim**: implementasikan adapter `{ read, write, remove }` lalu `storage.useAdapter(...)`,
  atau ganti isi `storageService` dengan panggilan API — UI tidak perlu diubah.
- **Worker otomatis**: `runFontXray(buffer, fileName)` di `src/workers/fontXrayWorker.js`
  bisa diimpor langsung di Node; entitas `jobs` sudah mencatat status QUEUED/RUNNING/DONE/FAILED.
- **Fase 2** CSV analytics → `market_metrics_monthly`; **Fase 3** generator copy AI → `marketing_kits.copy_drafts`.
