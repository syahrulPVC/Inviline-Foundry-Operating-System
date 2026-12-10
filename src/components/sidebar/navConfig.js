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
} from 'lucide-react';

/**
 * Struktur navigasi sidebar. Setiap item memetakan ke rute yang sudah ada
 * (#/<modul>/<fontId|->/<view>) — tidak ada menu yang mengarah ke fitur kosong.
 *
 *  - `to(ctx)`     → argumen navigate(mod, fontId, view)
 *  - `active(r)`   → apakah item aktif untuk rute r = { mod, fontId, view }
 *  - `sub: true`   → sub-panel dari modul lain (ditandai chevron `>` redup)
 *  - `keywords`    → kunci i18n tambahan untuk Quick Find
 */
const INSPECTOR_SIDE_TABS = ['styles', 'schedule'];

export const NAV_GROUPS = [
  {
    id: 'core',
    items: [
      { id: 'overview', icon: Gauge, to: () => ['control'], active: (r) => r.mod === 'control' && r.view !== 'analytics', keywords: ['nav.control'] },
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
    ],
  },
  {
    id: 'audit',
    items: [
      { id: 'watchdog', icon: ShieldAlert, to: () => ['watchdog'], active: (r) => r.mod === 'watchdog', keywords: ['nav.watchdog'] },
      { id: 'release', icon: ClipboardCheck, to: () => ['tracking'], active: (r) => r.mod === 'tracking' && r.view !== 'calendar', keywords: ['nav.tracking', 'tracking.tab_log'] },
      { id: 'notes', icon: MessagesSquare, to: () => ['notes'], active: (r) => r.mod === 'notes', keywords: ['nav.notes'], badge: 'alerts' },
    ],
  },
  {
    id: 'growth',
    items: [
      {
        id: 'schedule',
        icon: CalendarClock,
        to: () => ['tracking', null, 'calendar'],
        active: (r) => (r.mod === 'tracking' && r.view === 'calendar') || (r.mod === 'catalog' && !!r.fontId && r.view === 'schedule'),
        keywords: ['tracking.tab_calendar', 'tab.schedule'],
      },
      { id: 'channels', icon: Store, to: () => ['marketing'], active: (r) => r.mod === 'marketing', keywords: ['nav.marketing'] },
      { id: 'analytics', icon: BarChart3, sub: true, to: () => ['control', null, 'analytics'], active: (r) => r.mod === 'control' && r.view === 'analytics', keywords: ['control.channels', 'control.categories'] },
    ],
  },
  {
    id: 'system',
    items: [
      { id: 'backup', icon: DatabaseBackup, to: () => ['system', null, 'backup'], active: (r) => r.mod === 'system' && r.view !== 'settings', keywords: ['backup.export', 'backup.import'] },
      { id: 'settings', icon: Settings2, to: () => ['system', null, 'settings'], active: (r) => r.mod === 'system' && r.view === 'settings', keywords: ['lang.label'], badge: 'lang' },
    ],
  },
];

export const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items.map((it) => ({ ...it, group: g.id })));
