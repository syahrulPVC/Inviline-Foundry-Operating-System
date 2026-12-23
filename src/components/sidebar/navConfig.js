import {
  Gauge,
  LibraryBig,
  ScanSearch,
  Shapes,
  ShieldAlert,
  ClipboardCheck,
  MessagesSquare,
  CalendarClock,
  Store,
  BarChart3,
  DatabaseBackup,
  Settings2,
  Keyboard,
  Factory,
  Megaphone,
  Cog,
  PackageCheck,
  FileText,
  Languages,
  Landmark,
  GitCompareArrows,
  Radar,
  Rocket,
  FileSpreadsheet,
  PenTool,
  BookOpenCheck,
  FileUp,
  ScanLine,
  ScanText,
  ClipboardPenLine,
} from 'lucide-react';

/**
 * Struktur navigasi sidebar: Overview tersemat + tiga board (Produksi,
 * Marketing & Distribusi, Sistem). Setiap item memetakan ke rute yang sudah ada
 * (#/<modul>/<fontId|->/<view>) — tidak ada menu yang mengarah ke fitur kosong.
 *
 *  - `to(ctx)`     → argumen navigate(mod, fontId, view)
 *  - `active(r)`   → apakah item aktif untuk rute r = { mod, fontId, view }
 *  - `sub: true`   → sub-panel dari modul lain (ditandai chevron `>` redup)
 *  - `keywords`    → kunci i18n tambahan untuk Quick Find
 */
const INSPECTOR_SIDE_TABS = ['styles', 'schedule'];
const SYSTEM_SUB_VIEWS = ['settings', 'shortcuts', 'csv'];

/** Item lintas tim, disematkan di atas semua board. */
export const NAV_PINNED = [
  { id: 'overview', icon: Gauge, to: () => ['control'], active: (r) => r.mod === 'control' && r.view !== 'analytics', keywords: ['nav.control'] },
  // Kesiapan rilis lintas modul — dipakai produksi & marketing, jadi disematkan tepat di bawah Ringkasan.
  { id: 'readiness', icon: Rocket, to: () => ['readiness'], active: (r) => r.mod === 'readiness', keywords: ['nav.readiness', 'readiness.keywords'] },
];

/**
 * Board = wadah per area kerja tim. `accent` menentukan warna penanda board
 * (garis kiri, ikon header, titik di hasil Quick Find).
 */
export const NAV_BOARDS = [
  {
    id: 'production',
    icon: Factory,
    accent: 'lime',
    items: [
      { id: 'catalog', icon: LibraryBig, to: () => ['catalog'], active: (r) => r.mod === 'catalog' && !r.fontId, keywords: ['nav.catalog'] },
      {
        id: 'lab',
        icon: ScanSearch,
        sub: true,
        needsFont: true,
        to: (ctx) => (ctx.fontId ? ['catalog', ctx.fontId, 'glyphs'] : ['catalog']),
        active: (r) => r.mod === 'catalog' && !!r.fontId && !INSPECTOR_SIDE_TABS.includes(r.view),
        keywords: ['tab.glyphs', 'tab.specimen', 'tab.metrics'],
      },
      {
        id: 'styles',
        icon: Shapes,
        sub: true,
        needsFont: true,
        to: (ctx) => (ctx.fontId ? ['catalog', ctx.fontId, 'styles'] : ['catalog']),
        active: (r) => r.mod === 'catalog' && !!r.fontId && r.view === 'styles',
        keywords: ['tab.styles'],
      },
      { id: 'watchdog', icon: ShieldAlert, to: () => ['watchdog'], active: (r) => r.mod === 'watchdog', keywords: ['nav.watchdog'] },
      { id: 'notes', icon: MessagesSquare, to: () => ['notes'], active: (r) => r.mod === 'notes', keywords: ['nav.notes'], badge: 'alerts' },
      { id: 'release', icon: ClipboardCheck, to: () => ['tracking'], active: (r) => r.mod === 'tracking' && r.view !== 'calendar', keywords: ['nav.tracking', 'tracking.tab_log'] },
      { id: 'coverage', icon: Languages, to: () => ['coverage'], active: (r) => r.mod === 'coverage', keywords: ['nav.coverage', 'glyphcov.keywords'] },
      { id: 'bundle', icon: PackageCheck, to: () => ['bundle'], active: (r) => r.mod === 'bundle', keywords: ['nav.bundle', 'bundle.keywords'] },
      { id: 'cannibal', icon: GitCompareArrows, to: () => ['cannibal'], active: (r) => r.mod === 'cannibal', keywords: ['nav.cannibal', 'cannibal.keywords'] },
    ],
  },
  {
    // Setoran sketch font designer. `scoped` = disembunyikan (bukan digembok) bila sesi tidak berhak.
    id: 'designer',
    icon: PenTool,
    accent: 'sky',
    items: [
      { id: 'guidelines', icon: BookOpenCheck, to: () => ['guidelines'], active: (r) => r.mod === 'guidelines', keywords: ['nav.guidelines'] },
      { id: 'reader', icon: ScanText, to: () => ['reader'], active: (r) => r.mod === 'reader', keywords: ['nav.reader', 'reader.keywords'] },
      { id: 'submissions', icon: FileUp, scoped: true, to: () => ['submissions'], active: (r) => r.mod === 'submissions', keywords: ['nav.submissions'] },
      { id: 'detections', icon: ScanLine, scoped: true, to: () => ['detections'], active: (r) => r.mod === 'detections', keywords: ['nav.detections'] },
      { id: 'review', icon: ClipboardPenLine, scoped: true, to: () => ['review'], active: (r) => r.mod === 'review', keywords: ['nav.review'] },
    ],
  },
  {
    id: 'marketing',
    icon: Megaphone,
    accent: 'violet',
    items: [
      {
        id: 'schedule',
        icon: CalendarClock,
        to: () => ['tracking', null, 'calendar'],
        active: (r) => (r.mod === 'tracking' && r.view === 'calendar') || (r.mod === 'catalog' && !!r.fontId && r.view === 'schedule'),
        keywords: ['tracking.tab_calendar', 'tab.schedule'],
      },
      { id: 'channels', icon: Store, to: () => ['marketing'], active: (r) => r.mod === 'marketing', keywords: ['nav.marketing'] },
      { id: 'listing', icon: FileText, to: () => ['listing'], active: (r) => r.mod === 'listing', keywords: ['nav.listing', 'listing.keywords'] },
      { id: 'ledger', icon: Landmark, to: () => ['ledger'], active: (r) => r.mod === 'ledger', keywords: ['nav.ledger', 'ledger.keywords'] },
      { id: 'trends', icon: Radar, to: () => ['trends'], active: (r) => r.mod === 'trends', keywords: ['nav.trends', 'trends.keywords'] },
      { id: 'analytics', icon: BarChart3, sub: true, to: () => ['control', null, 'analytics'], active: (r) => r.mod === 'control' && r.view === 'analytics', keywords: ['control.channels', 'control.categories'] },
    ],
  },
  {
    id: 'system',
    icon: Cog,
    accent: 'steel',
    items: [
      { id: 'settings', icon: Settings2, to: () => ['system', null, 'settings'], active: (r) => r.mod === 'system' && r.view === 'settings', keywords: ['lang.label'], badge: 'lang' },
      { id: 'backup', icon: DatabaseBackup, to: () => ['system', null, 'backup'], active: (r) => r.mod === 'system' && !SYSTEM_SUB_VIEWS.includes(r.view), keywords: ['backup.export', 'backup.import'] },
      { id: 'csv', icon: FileSpreadsheet, to: () => ['system', null, 'csv'], active: (r) => r.mod === 'system' && r.view === 'csv', keywords: ['csv.keywords'] },
      { id: 'shortcuts', icon: Keyboard, to: () => ['system', null, 'shortcuts'], active: (r) => r.mod === 'system' && r.view === 'shortcuts', keywords: ['system.shortcuts', 'sidebar.find'] },
    ],
  },
];

/** Daftar datar untuk Quick Find; `board` = id board asal ('general' untuk item tersemat). */
export const NAV_ITEMS = [
  ...NAV_PINNED.map((it) => ({ ...it, board: 'general' })),
  ...NAV_BOARDS.flatMap((b) => b.items.map((it) => ({ ...it, board: b.id }))),
];
