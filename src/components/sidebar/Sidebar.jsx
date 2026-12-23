import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  ChevronRight,
  ChevronsUpDown,
  Check,
  PanelLeftClose,
  PanelLeftOpen,
  Bell,
  MoreHorizontal,
  Download,
  Upload,
  RotateCcw,
  DatabaseBackup,
  X,
  FileType2,
  CornerDownLeft,
  ChevronDown,
  Leaf,
  LogOut,
  LockKeyhole,
} from 'lucide-react';
import storage from '../../services/storageService.js';
import { useI18n } from '../../i18n/index.jsx';
import { useEntity } from '../../hooks/useStore.js';
import { useBackupActions } from '../../hooks/useBackupActions.js';
import { useAccess, useSession } from '../../hooks/useAuth.js';
import { useHolo } from '../holo/HoloProvider.jsx';
import { RoleBadge } from '../auth/AdminAccessRequired.jsx';
import { StorageStatusBadge } from '../storage/StorageSync.jsx';
import { openQcAlerts } from '../../services/qcAlerts.js';
import { logout } from '../../services/authService.js';
import { cx } from '../ui.jsx';
import { NAV_PINNED, NAV_BOARDS, NAV_ITEMS } from './navConfig.js';

export const APP_VERSION = 'v0.3';
const MAX_FONT_RESULTS = 6;

/** Tutup popover saat klik di luar / Esc. */
function useDismiss(open, setOpen, ref) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen, ref]);
}

function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return el.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

const itemBase =
  'group relative flex w-full cursor-pointer items-center gap-2.5 rounded-md text-left text-[13px] transition-[color,background-color,box-shadow] duration-180 ease-out';
const itemActive =
  'bg-steel-2 text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.07)] ring-1 ring-line-bright/60 before:absolute before:inset-y-1.5 before:w-0.5 before:rounded-full before:bg-lime-400';

/** Warna penanda per board (kelas statis agar terbaca Tailwind). */
const ACCENT = {
  general: { dot: 'bg-chrome', icon: 'text-chrome', bar: 'bg-chrome', tint: 'from-white/[0.03]' },
  lime: { dot: 'bg-lime-400', icon: 'text-lime-400', bar: 'bg-lime-400', tint: 'from-lime-400/[0.07]' },
  violet: { dot: 'bg-violet-400', icon: 'text-violet-300', bar: 'bg-violet-400', tint: 'from-violet-400/[0.08]' },
  sky: { dot: 'bg-sky-400', icon: 'text-sky-300', bar: 'bg-sky-400', tint: 'from-sky-400/[0.08]' },
  steel: { dot: 'bg-ink-4', icon: 'text-ink-3', bar: 'bg-steel-4', tint: 'from-white/[0.03]' },
};
const BOARD_ACCENT = Object.fromEntries([['general', 'general'], ...NAV_BOARDS.map((b) => [b.id, b.accent])]);
const COLLAPSE_PREF = 'sidebar_boards_collapsed';
const itemIdle = 'text-ink-2 hover:bg-panel-2 hover:text-ink';

/**
 * Sidebar vertikal Inviline Foundry OS.
 * - rail: true → mode ikon saja (desktop, diciutkan)
 * - drawer: true → dirender sebagai drawer (< 1024px), tombol tutup tampil
 */
export default function Sidebar({ route, navigate, rail, onToggleRail, drawer, onClose, findRef }) {
  const { t, lang } = useI18n();
  const fonts = useEntity('fonts');
  const notes = useEntity('handover_notes');
  const openAlerts = useMemo(() => openQcAlerts(notes, fonts).length, [notes, fonts]);
  const backup = useBackupActions();
  const session = useSession();
  const access = useAccess();
  const { eco, setEco } = useHolo();
  const initials = (session?.email ?? 'IF').replace(/@.*/, '').replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || 'IF';

  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const switcherRef = useRef(null);
  const menuRef = useRef(null);
  useDismiss(switcherOpen, setSwitcherOpen, switcherRef);
  useDismiss(menuOpen, setMenuOpen, menuRef);

  // Board yang diciutkan (persisten lewat preferensi).
  const [collapsedBoards, setCollapsedBoards] = useState(() => {
    const v = storage.getPref(COLLAPSE_PREF, []);
    return Array.isArray(v) ? v : [];
  });
  const toggleBoard = (id) =>
    setCollapsedBoards((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      storage.setPref(COLLAPSE_PREF, next);
      return next;
    });

  // Font konteks untuk Lab / Style Families: font yang sedang dibuka, atau font pertama.
  const sortedFonts = useMemo(() => [...fonts].sort((a, b) => a.tracking_code.localeCompare(b.tracking_code)), [fonts]);
  const lastFontRef = useRef(null);
  if (route.mod === 'catalog' && route.fontId && fonts.some((f) => f.id === route.fontId)) lastFontRef.current = route.fontId;
  const ctxFontId = (lastFontRef.current && fonts.some((f) => f.id === lastFontRef.current) ? lastFontRef.current : sortedFonts[0]?.id) ?? null;

  const go = (item) => {
    const [mod, fontId = null, view = null] = item.to({ fontId: ctxFontId });
    navigate(mod, fontId, view);
    onClose?.();
  };

  const label = (id) => t(`sidebar.item_${id}`);
  // Item yang rutenya khusus admin untuk sesi aktif (peran `team`): tetap tampil dengan gembok,
  // klik membuka layar Admin Access Required.
  const isLocked = (item) => {
    const [mod, , view = null] = item.to({ fontId: ctxFontId });
    return !access.canRoute({ mod, view });
  };
  // font_designer hanya melihat modulnya sendiri; item `scoped` hilang untuk peran yang tidak berhak.
  const isVisible = (item) => !(access.isDesigner || item.scoped) || !isLocked(item);
  const pinned = NAV_PINNED.filter(isVisible);
  const boards = NAV_BOARDS.map((b) => ({ ...b, items: b.items.filter(isVisible) })).filter((b) => b.items.length);
  const lockIcon = <LockKeyhole className="size-3 shrink-0 text-amber-300/80" aria-hidden="true" />;

  // ---- Quick Find
  const term = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!term) return [];
    const menu = NAV_ITEMS.filter(isVisible).filter((it) =>
      [label(it.id), t(`sidebar.board_${it.board}`), ...(it.keywords ?? []).map((k) => t(k))].some((s) => s.toLowerCase().includes(term)),
    ).map((it) => ({ kind: 'menu', key: `m-${it.id}`, item: it }));
    const fontHits = (access.isDesigner ? [] : sortedFonts)
      .filter((f) => [f.name, f.tracking_code, f.family_name, f.designer].some((v) => String(v ?? '').toLowerCase().includes(term)))
      .slice(0, MAX_FONT_RESULTS)
      .map((f) => ({ kind: 'font', key: `f-${f.id}`, font: f }));
    return [...menu, ...fontHits];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, sortedFonts, lang, session]);

  useEffect(() => setCursor(0), [term]);

  const pick = (r) => {
    if (!r) return;
    if (r.kind === 'menu') go(r.item);
    else {
      navigate('catalog', r.font.id);
      onClose?.();
    }
    setQuery('');
    findRef.current?.blur();
  };

  const onFindKey = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(results[cursor]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (query) setQuery('');
      else e.currentTarget.blur();
    }
  };

  const badgeFor = (item) => {
    if (item.badge === 'alerts' && openAlerts > 0)
      return <span className="rounded-full bg-ink px-1.5 font-mono text-[10px] leading-4 font-semibold text-forge tabular-nums">{openAlerts}</span>;
    if (item.badge === 'lang') return <span className="rounded bg-forge px-1 font-mono text-[10px] leading-4 font-semibold text-ink-3 uppercase ring-1 ring-line">{lang}</span>;
    if (item.id === 'catalog') return <span className="font-mono text-[10px] text-ink-4 tabular-nums">{fonts.length}</span>;
    return null;
  };

  const renderItem = (item, barPos) => {
    const active = item.active(route);
    const Icon = item.icon;
    const disabled = item.needsFont && !ctxFontId;
    const locked = isLocked(item);
    const badge = locked ? lockIcon : badgeFor(item);
    return (
      <li key={item.id}>
        <button
          onClick={() => go(item)}
          aria-current={active ? 'page' : undefined}
          title={locked ? t('access.locked_item', { item: label(item.id) }) : rail ? label(item.id) : disabled ? t('sidebar.needs_font') : t(`sidebar.hint_${item.id}`)}
          aria-label={rail || locked ? (locked ? t('access.locked_item', { item: label(item.id) }) : label(item.id)) : undefined}
          className={cx(itemBase, 'h-8', rail ? 'justify-center px-0' : 'px-2', active ? cx(itemActive, barPos) : itemIdle, disabled && 'opacity-75')}
        >
          <Icon className={cx('size-4 shrink-0', active ? 'text-chrome' : 'text-ink-3 group-hover:text-ink-2')} aria-hidden="true" />
          {!rail && (
            <>
              <span className={cx('min-w-0 flex-1 truncate', (item.sub || locked) && !active && 'text-ink-3')}>{label(item.id)}</span>
              {badge}
              {item.sub && <ChevronRight className={cx('size-3.5 shrink-0', active ? 'text-ink-3' : 'text-ink-4')} aria-hidden="true" />}
            </>
          )}
          {rail && item.badge === 'alerts' && openAlerts > 0 && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-ink" aria-hidden="true" />}
          {rail && locked && <span className="absolute top-0.5 right-0.5">{lockIcon}</span>}
        </button>
      </li>
    );
  };

  const menuAction = (fn) => () => {
    setMenuOpen(false);
    fn();
  };

  return (
    <div className="brushed-steel flex h-full w-full flex-col border-r border-line text-ink-2">
      {/* ---- Header & foundry switcher */}
      <div className={cx('flex items-center gap-1 pt-3 pb-2', rail ? 'flex-col px-2' : 'pr-2 pl-3')}>
        <div ref={switcherRef} className={cx('relative', !rail && 'min-w-0 flex-1')}>
          <button
            onClick={() => (rail ? onToggleRail() : setSwitcherOpen((o) => !o))}
            aria-haspopup={rail ? undefined : 'menu'}
            aria-expanded={rail ? undefined : switcherOpen}
            title={rail ? t('sidebar.expand') : t('sidebar.switcher')}
            className={cx('flex w-full cursor-pointer items-center gap-2 rounded-lg p-1.5 text-left transition-colors duration-180 hover:bg-panel-2', switcherOpen && 'bg-panel-2')}
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-md bg-lime-400 font-display text-[12px] font-bold text-forge shadow-[inset_0_-2px_0_rgb(0_0_0/0.25),0_0_0_1px_rgb(255_255_255/0.35)]">In</span>
            {!rail && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-[12.5px] leading-tight font-semibold tracking-tight text-ink">Inviline Foundry OS</span>
                  <span className="mt-0.5 flex items-center gap-1.5">
                    <span className="rounded bg-forge px-1 font-mono text-[9.5px] leading-4 text-ink-3 ring-1 ring-line">{APP_VERSION}</span>
                    <span className="flex items-center gap-1 rounded bg-lime-400/10 px-1 font-mono text-[9.5px] leading-4 font-semibold tracking-wider text-lime-300 uppercase ring-1 ring-lime-400/25">
                      <span className="size-1.5 rounded-full bg-lime-400" aria-hidden="true" />
                      {t('sidebar.status_local')}
                    </span>
                  </span>
                </span>
                <ChevronsUpDown className="size-3.5 shrink-0 text-ink-4" aria-hidden="true" />
              </>
            )}
          </button>
          {switcherOpen && !rail && (
            <div role="menu" className="metal-panel absolute top-full right-0 left-0 z-50 mt-1 rounded-lg bg-panel p-1 ring-1 ring-line-strong">
              <p className="px-2 pt-1.5 pb-1 font-mono text-[10px] tracking-[0.16em] text-ink-4 uppercase">{t('sidebar.workspaces')}</p>
              <button role="menuitemradio" aria-checked="true" onClick={() => setSwitcherOpen(false)} className="flex w-full cursor-pointer items-center gap-2 rounded-md bg-steel px-2 py-1.5 text-left text-xs text-ink transition-colors duration-180">
                <span className="grid size-5 place-items-center rounded bg-lime-400 font-display text-[9px] font-bold text-forge">In</span>
                <span className="flex-1 truncate">Inviline Foundry</span>
                <Check className="size-3.5 text-lime-400" aria-hidden="true" />
              </button>
              <p className="px-2 pt-1.5 pb-1 text-[11px] leading-snug text-ink-4">{t('sidebar.workspace_hint')}</p>
            </div>
          )}
        </div>
        {drawer ? (
          <button onClick={onClose} title={t('common.close')} aria-label={t('common.close')} className="cursor-pointer rounded-md p-1.5 text-ink-3 transition-colors duration-180 hover:bg-panel-2 hover:text-ink">
            <X className="size-4" />
          </button>
        ) : (
          <button
            onClick={onToggleRail}
            title={rail ? t('sidebar.expand') : t('sidebar.collapse')}
            aria-label={rail ? t('sidebar.expand') : t('sidebar.collapse')}
            className="cursor-pointer rounded-md p-1.5 text-ink-3 transition-colors duration-180 hover:bg-panel-2 hover:text-ink"
          >
            {rail ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        )}
      </div>

      {/* ---- Quick Find */}
      <div className={cx('pb-2', rail ? 'px-2' : 'px-3')}>
        {rail ? (
          <button
            onClick={() => {
              onToggleRail();
              requestAnimationFrame(() => findRef.current?.focus());
            }}
            title={`${t('sidebar.find')} (F)`}
            aria-label={t('sidebar.find')}
            className="grid h-8 w-full cursor-pointer place-items-center rounded-md bg-field text-ink-3 ring-1 ring-line transition-colors duration-180 hover:text-ink hover:ring-line-strong"
          >
            <Search className="size-4" />
          </button>
        ) : (
          <label className="group flex h-8 cursor-text items-center gap-2 rounded-md bg-field px-2 ring-1 ring-line transition-[box-shadow,color] duration-180 focus-within:ring-line-bright hover:ring-line-strong">
            <Search className="size-4 shrink-0 text-ink-4 group-focus-within:text-ink-2" aria-hidden="true" />
            <input
              ref={findRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onFindKey}
              placeholder={t('sidebar.find_placeholder')}
              aria-label={t('sidebar.find')}
              aria-controls="sidebar-find-results"
              aria-activedescendant={results[cursor] ? `find-${results[cursor].key}` : undefined}
              role="combobox"
              aria-expanded={!!term}
              className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none focus-visible:outline-none"
            />
            {query ? (
              <button onClick={() => setQuery('')} aria-label={t('sidebar.find_clear')} className="cursor-pointer rounded p-0.5 text-ink-4 transition-colors duration-180 hover:text-ink">
                <X className="size-3.5" />
              </button>
            ) : (
              <kbd className="rounded border border-line-strong bg-steel px-1.5 font-mono text-[10px] leading-4 text-ink-3" title={t('sidebar.find_shortcut')}>
                F
              </kbd>
            )}
          </label>
        )}
      </div>

      {/* ---- Navigasi / hasil Quick Find */}
      <nav className={cx('min-h-0 flex-1 overflow-y-auto pb-2', rail ? 'px-2' : 'px-3')} aria-label={t('sidebar.nav_label')}>
        {term && !rail ? (
          <div id="sidebar-find-results" role="listbox" aria-label={t('sidebar.find_results')}>
            {results.length === 0 && <p className="px-2 py-3 text-xs text-ink-4">{t('sidebar.find_empty', { query: query.trim() })}</p>}
            {['menu', 'font'].map((kind) => {
              const rows = results.map((r, i) => ({ r, i })).filter(({ r }) => r.kind === kind);
              if (!rows.length) return null;
              return (
                <div key={kind} className="border-t border-line-soft pt-2 pb-1 first:border-t-0 first:pt-0">
                  <p className="px-2 pb-1 font-mono text-[10px] tracking-[0.16em] text-ink-4 uppercase">{t(kind === 'menu' ? 'sidebar.find_menu' : 'sidebar.find_fonts')}</p>
                  {rows.map(({ r, i }) => {
                    const Icon = r.kind === 'menu' ? r.item.icon : FileType2;
                    return (
                      <button
                        key={r.key}
                        id={`find-${r.key}`}
                        role="option"
                        aria-selected={cursor === i}
                        onMouseEnter={() => setCursor(i)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => pick(r)}
                        className={cx(itemBase, 'h-8 px-2', cursor === i ? 'bg-steel-2 text-ink ring-1 ring-line-strong' : itemIdle)}
                      >
                        <Icon className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{r.kind === 'menu' ? label(r.item.id) : r.font.name}</span>
                        {r.kind === 'font' ? (
                          <span className="font-mono text-[10px] text-ink-4">{r.font.tracking_code}</span>
                        ) : (
                          <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-ink-4">
                            <span className={cx('size-1.5 shrink-0 rounded-full', ACCENT[BOARD_ACCENT[r.item.board]].dot)} aria-hidden="true" />
                            <span>{t(`sidebar.board_${r.item.board}_short`)}</span>
                          </span>
                        )}
                        {r.kind === 'menu' && isLocked(r.item) && lockIcon}
                        {cursor === i && <CornerDownLeft className="size-3 shrink-0 text-ink-4" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        ) : (
          <div className={cx(rail ? 'space-y-2' : 'space-y-2.5')}>
            <ul className="space-y-px">{pinned.map((item) => renderItem(item, 'before:-left-2'))}</ul>
            {boards.map((board) => {
              const accent = ACCENT[board.accent];
              const BoardIcon = board.icon;
              const boardName = t(`sidebar.board_${board.id}`);
              if (rail)
                return (
                  <div key={board.id} role="group" aria-label={boardName} className="space-y-px border-t border-line pt-2">
                    <span className={cx('mx-auto mb-1.5 block h-0.5 w-5 rounded-full', accent.bar)} title={boardName} aria-hidden="true" />
                    <ul className="space-y-px">{board.items.map((item) => renderItem(item, 'before:-left-2'))}</ul>
                  </div>
                );
              const collapsedBoard = collapsedBoards.includes(board.id);
              const activeItem = board.items.find((it) => it.active(route));
              const visible = collapsedBoard ? (activeItem ? [activeItem] : []) : board.items;
              const alertCount = board.items.some((it) => it.badge === 'alerts') ? openAlerts : 0;
              return (
                <section key={board.id} aria-labelledby={`board-${board.id}`} className="relative rounded-lg bg-forge/70 ring-1 ring-line shadow-[inset_0_1px_0_rgb(255_255_255/0.03)]">
                  <span className={cx('absolute inset-y-2 left-0 w-[3px] rounded-r-full', accent.bar)} aria-hidden="true" />
                  <button
                    onClick={() => toggleBoard(board.id)}
                    aria-expanded={!collapsedBoard}
                    aria-controls={`board-items-${board.id}`}
                    title={t(collapsedBoard ? 'sidebar.board_expand' : 'sidebar.board_collapse', { board: boardName })}
                    className={cx(
                      'flex w-full cursor-pointer items-center gap-2 rounded-t-lg bg-linear-to-r to-transparent py-1.5 pr-2 pl-3 text-left transition-colors duration-180 hover:bg-panel-2',
                      accent.tint,
                      collapsedBoard && !visible.length ? 'rounded-b-lg' : 'border-b border-line-soft',
                    )}
                  >
                    <BoardIcon className={cx('size-4 shrink-0', accent.icon)} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span id={`board-${board.id}`} className="block truncate text-[12px] leading-tight font-semibold text-ink">{boardName}</span>
                      <span className="block truncate font-mono text-[9.5px] leading-tight tracking-[0.06em] text-ink-4 uppercase">{t(`sidebar.board_${board.id}_team`)}</span>
                    </span>
                    {collapsedBoard && alertCount > 0 && <span className="size-1.5 shrink-0 rounded-full bg-ink" aria-hidden="true" />}
                    <span className="font-mono text-[10px] text-ink-4 tabular-nums">{board.items.length}</span>
                    <ChevronDown className={cx('size-3.5 shrink-0 text-ink-4 transition-transform duration-180', collapsedBoard && '-rotate-90')} aria-hidden="true" />
                  </button>
                  {visible.length > 0 && (
                    <ul id={`board-items-${board.id}`} className="space-y-px p-1">
                      {visible.map((item) => renderItem(item, 'before:-left-1'))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </nav>

      {/* ---- Status Storage & Sync (Supabase / fallback lokal) → Sistem › Pengaturan */}
      {!access.isDesigner && (
        <div className={cx('border-t border-line px-2 pt-2', rail && 'flex justify-center')}>
          <StorageStatusBadge
            compact={rail}
            onClick={() => {
              navigate('system', null, 'settings');
              onClose?.();
            }}
          />
        </div>
      )}

      {/* ---- Profil & aksi bawah */}
      <div className={cx('relative p-2', rail ? 'flex flex-col items-center gap-1' : 'flex flex-wrap items-center gap-1')} ref={menuRef}>
        {rail && session && (
          <span title={`${session.email} · ${t(`auth.role_${session.role}`)}`}>
            <RoleBadge role={session.role} compact />
          </span>
        )}
        {!rail && (
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1" title={session ? `${session.email} · ${t(`auth.role_${session.role}`)}` : undefined}>
            <span className="relative grid size-7 shrink-0 place-items-center rounded-md bg-steel font-mono text-[10px] font-semibold text-ink ring-1 ring-line-strong">
              {initials}
              <span className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-lime-400 ring-2 ring-forge" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-medium text-ink">{session?.email ?? 'Inviline Foundry'}</span>
              {session ? (
                <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
                  <RoleBadge role={session.role} />
                  <span className="truncate font-mono text-[10px] text-ink-4">{t(`auth.role_short_${session.role}`)}</span>
                </span>
              ) : (
                <span className="block truncate font-mono text-[10px] text-ink-4">{t('sidebar.profile_sub', { count: fonts.length })}</span>
              )}
            </span>
          </div>
        )}
        {!access.isDesigner && (<>
        <button
          onClick={() => {
            navigate('notes');
            onClose?.();
          }}
          title={openAlerts ? t('sidebar.alerts_open', { count: openAlerts }) : t('sidebar.alerts_none')}
          aria-label={openAlerts ? t('sidebar.alerts_open', { count: openAlerts }) : t('sidebar.alerts_none')}
          className="relative cursor-pointer rounded-md p-1.5 text-ink-3 transition-colors duration-180 hover:bg-panel-2 hover:text-ink"
        >
          <Bell className="size-4" />
          {openAlerts > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-ink px-1 text-center font-mono text-[9px] leading-4 font-semibold text-forge tabular-nums">{openAlerts}</span>
          )}
        </button>
        <button
          onClick={() => setMenuOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title={t('sidebar.more')}
          aria-label={t('sidebar.more')}
          className={cx('cursor-pointer rounded-md p-1.5 text-ink-3 transition-colors duration-180 hover:bg-panel-2 hover:text-ink', menuOpen && 'bg-panel-2 text-ink')}
        >
          <MoreHorizontal className="size-4" />
        </button>
        </>)}
        {menuOpen && !access.isDesigner && (
          <div role="menu" className={cx('metal-panel absolute bottom-full z-50 mb-1 w-56 rounded-lg bg-panel p-1 ring-1 ring-line-strong', rail ? 'left-2' : 'right-2')}>
            <p className="px-2 pt-1.5 pb-1 font-mono text-[10px] tracking-[0.16em] text-ink-4 uppercase">{t('backup.section')}</p>
            {access.can('data_backup') ? (
              <>
                <MenuItem icon={Download} onClick={menuAction(backup.exportJson)}>{t('backup.export')}</MenuItem>
                <MenuItem icon={Upload} onClick={menuAction(backup.pickImport)}>{t('backup.import')}</MenuItem>
                <MenuItem icon={DatabaseBackup} onClick={menuAction(() => go(NAV_ITEMS.find((i) => i.id === 'backup')))}>{t('sidebar.item_backup')}</MenuItem>
              </>
            ) : (
              <p className="flex gap-2 px-2 py-1.5 text-[11.5px] leading-snug text-ink-3">
                <LockKeyhole className="mt-0.5 size-3.5 shrink-0 text-amber-300/80" aria-hidden="true" />
                {t('access.menu_locked')}
              </p>
            )}
            {access.can('data_reset') && (
              <>
                <div className="my-1 border-t border-line-soft" />
                <MenuItem icon={RotateCcw} danger onClick={menuAction(backup.reset)}>{t('backup.reset')}</MenuItem>
              </>
            )}
          </div>
        )}
        <button
          type="button"
          role="switch"
          aria-checked={eco}
          aria-label={t('holo.switch')}
          title={t('holo.switch')}
          onClick={() => setEco(!eco)}
          className={cx(
            'flex cursor-pointer items-center gap-1.5 rounded-md ring-1 transition-colors duration-180',
            eco ? 'bg-ink text-forge ring-ink' : 'text-ink-3 ring-line hover:bg-panel-2 hover:text-ink',
            rail ? 'p-1.5' : 'h-7 basis-full justify-center px-2 text-[11.5px] font-medium',
          )}
        >
          <Leaf className="size-3.5" aria-hidden="true" />
          {!rail && <span>{t('holo.title')}: {eco ? t('holo.on') : t('holo.off')}</span>}
        </button>
        <button
          onClick={() => {
            setMenuOpen(false);
            onClose?.();
            logout();
          }}
          title={t('auth.logout_hint')}
          aria-label={t('auth.logout_switch')}
          className={cx(
            'flex cursor-pointer items-center gap-1.5 rounded-md text-ink-3 ring-1 ring-line transition-colors duration-180 hover:bg-rose-500/10 hover:text-rose-300 hover:ring-rose-500/30',
            rail ? 'p-1.5' : 'h-7 basis-full justify-center px-2 text-[11.5px] font-medium',
          )}
        >
          <LogOut className="size-3.5" aria-hidden="true" />
          {!rail && <span>{t('auth.logout_switch')}</span>}
        </button>
        <input {...backup.inputProps} />
      </div>
    </div>
  );
}

function MenuItem({ icon: Icon, children, danger, onClick }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      className={cx(
        'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors duration-180',
        danger ? 'text-ink-3 hover:bg-rose-500/10 hover:text-rose-300' : 'text-ink-2 hover:bg-steel hover:text-ink',
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {children}
    </button>
  );
}

export { isTypingTarget };
