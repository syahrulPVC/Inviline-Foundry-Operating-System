import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import storage from './services/storageService.js';
import { ToastProvider } from './components/Toaster.jsx';
import UpdateNotice from './components/UpdateNotice.jsx';
import { I18nProvider, useI18n } from './i18n/index.jsx';
import { Button, cx } from './components/ui.jsx';
import Sidebar, { isTypingTarget } from './components/sidebar/Sidebar.jsx';
import AdminLoginGate from './components/auth/AdminLoginGate.jsx';
import AdminAccessRequired from './components/auth/AdminAccessRequired.jsx';
import { useAccess, useSession } from './hooks/useAuth.js';
import { homeFor, isScopedModule } from './services/accessPolicy.js';
import { retryRole, startRoleResolver } from './services/roleService.js';
import { startRealtime } from './lib/realtimeSync.js';
import { DENSE_MODULES, HoloProvider, useHolo } from './components/holo/HoloProvider.jsx';
import HoloBackdrop from './components/holo/HoloBackdrop.jsx';
import MetalPointer from './components/holo/MetalPointer.jsx';
import { useHoloMotion } from './components/holo/useHoloMotion.js';
import ControlRoom from './modules/ControlRoom.jsx';
import FontCatalog from './modules/FontCatalog.jsx';
import TrackingLog from './modules/TrackingLog.jsx';
import MarketingKit from './modules/MarketingKit.jsx';
import SharedNotes from './modules/SharedNotes.jsx';
import SystemSettings from './modules/SystemSettings.jsx';
// Polisi Font dimuat saat dibuka (mesin sidik jari + canvas tidak membebani bundle awal).
const FontWatchdog = lazy(() => import('./modules/FontWatchdog.jsx'));
// Board rilis (checklist paket & vault listing) juga dimuat saat dibuka.
const BundleChecklist = lazy(() => import('./modules/BundleChecklist.jsx'));
const ListingVault = lazy(() => import('./modules/ListingVault.jsx'));
// Matriks cakupan glyph/bahasa & ledger lisensi/royalti juga dimuat saat dibuka.
const CoverageMatrix = lazy(() => import('./modules/CoverageMatrix.jsx'));
const RoyaltyLedger = lazy(() => import('./modules/RoyaltyLedger.jsx'));
// Cek kanibalisasi internal (Produksi) & Trend Radar (Marketing) juga dimuat saat dibuka.
const CannibalCheck = lazy(() => import('./modules/CannibalCheck.jsx'));
const TrendRadar = lazy(() => import('./modules/TrendRadar.jsx'));
// Tabel inventaris: semua font dalam satu tabel yang bisa diisi langsung.
const InventoryTable = lazy(() => import('./modules/InventoryTable.jsx'));
// Analitik kanal: impor CSV marketplace + evaluasi penjualan & traffic.
const MarketAnalytics = lazy(() => import('./modules/MarketAnalytics.jsx'));
// Foundry Readiness & Command Overview (lintas modul) juga dimuat saat dibuka.
const ReadinessOverview = lazy(() => import('./modules/ReadinessOverview.jsx'));

// Setoran font designer: guidelines, upload + Sketch Detector, hasil deteksi, antrean review.
const GuidelinesBoard = lazy(() => import('./modules/GuidelinesBoard.jsx'));
const DesignerSubmissions = lazy(() => import('./modules/DesignerSubmissions.jsx'));
const DetectionResults = lazy(() => import('./modules/DetectionResults.jsx'));
const GlyphReader = lazy(() => import('./modules/GlyphReader.jsx'));
const SubmissionReview = lazy(() => import('./modules/SubmissionReview.jsx'));

startRoleResolver();

// Data lokal lama (skema v1) dinaikkan dulu. Tidak ada data contoh/seed:
// workspace baru selalu dimulai kosong (0 font, 0 alert, 0 tren, 0 ledger).
storage.migrateIfNeeded();
storage.initIfNeeded();

const MODULES = [
  { id: 'control', Component: ControlRoom },
  { id: 'readiness', Component: ReadinessOverview },
  { id: 'catalog', Component: FontCatalog },
  { id: 'inventory', Component: InventoryTable },
  { id: 'tracking', Component: TrackingLog },
  { id: 'marketing', Component: MarketingKit },
  { id: 'notes', Component: SharedNotes },
  { id: 'watchdog', Component: FontWatchdog },
  { id: 'bundle', Component: BundleChecklist },
  { id: 'listing', Component: ListingVault },
  { id: 'coverage', Component: CoverageMatrix },
  { id: 'ledger', Component: RoyaltyLedger },
  { id: 'cannibal', Component: CannibalCheck },
  { id: 'trends', Component: TrendRadar },
  { id: 'analytics', Component: MarketAnalytics },
  { id: 'guidelines', Component: GuidelinesBoard },
  { id: 'reader', Component: GlyphReader },
  { id: 'submissions', Component: DesignerSubmissions },
  { id: 'detections', Component: DetectionResults },
  { id: 'review', Component: SubmissionReview },
  { id: 'system', Component: SystemSettings },
];

const DESKTOP_QUERY = '(min-width: 1024px)';

function readHash() {
  const [mod, fontId, view] = window.location.hash.replace(/^#\/?/, '').split('/');
  return {
    mod: MODULES.some((m) => m.id === mod) ? mod : 'control',
    fontId: fontId && fontId !== '-' ? fontId : null,
    view: view || null,
  };
}

function useMediaQuery(query) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

function Shell() {
  const [route, setRoute] = useState(readHash);
  const { mod, fontId, view } = route;
  const { t } = useI18n();
  const access = useAccess();
  const roleError = useSession()?.roleError === true;
  // Role guard: rute khusus admin untuk sesi `team` → layar Admin Access Required.
  const blocked = !access.canRoute({ mod, view });
  // font_designer (semua rute di luar modulnya) & modul setoran yang bukan haknya → dialihkan.
  const redirectTo = blocked && (access.isDesigner || isScopedModule(mod)) ? homeFor(access.role) : null;
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const [rail, setRail] = useState(() => storage.getPref('sidebar_collapsed', false) === true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const findRef = useRef(null);
  const mainRef = useRef(null);
  const collapsed = isDesktop && rail;
  const { motion, setDense } = useHolo();
  const dense = DENSE_MODULES.includes(mod);
  useLayoutEffect(() => {
    setDense(dense);
    return () => setDense(false);
  }, [dense, setDense]);
  // Transisi sinematik per tampilan. Di katalog, memilih font / tab inspector tidak
  // memutar ulang seluruh halaman — hanya berpindah daftar ↔ detail.
  const motionKey = mod === 'catalog' ? `catalog:${fontId ? 'font' : 'list'}` : `${mod}:${view ?? ''}:${blocked}`;
  useHoloMotion(mainRef, motionKey, motion === 'full' && !dense);

  // Real-Time Database (Supabase Postgres + Realtime): auto-save & update langsung dari perangkat lain.
  // Tanpa Supabase → status OFF, data tetap di fallback lokal.
  // font_designer tidak punya akses ke data workspace, jadi mesin sync tidak dijalankan.
  useEffect(() => (access.isDesigner ? undefined : startRealtime()), [access.isDesigner]);
  // Aturan tier terbaru untuk gerbang rilis; saat offline salinan lokal terakhir yang dipakai.
  useEffect(() => {
    if (!access.isDesigner) import('./services/submissionService.js').then((m) => m.listGuidelines()).catch(() => {});
  }, [access.isDesigner]);

  useEffect(() => {
    if (!redirectTo) return;
    history.replaceState(null, '', `#/${redirectTo}`);
    setRoute(readHash());
  }, [redirectTo, mod]);

  useEffect(() => {
    const onHash = () => setRoute(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.title = `${blocked ? `${t('access.title')} · ` : ''}${t(`nav.${mod}`)} · Inviline Foundry OS`;
  }, [mod, t, blocked]);

  useEffect(() => {
    if (isDesktop) setDrawerOpen(false);
  }, [isDesktop]);

  const toggleRail = useCallback(() => {
    setRail((r) => {
      storage.setPref('sidebar_collapsed', !r);
      return !r;
    });
  }, []);

  const navigate = useCallback((nextMod, nextFont = null, nextView = null) => {
    window.location.hash = `/${nextMod}${nextFont ? `/${nextFont}` : nextView ? '/-' : ''}${nextView ? `/${nextView}` : ''}`;
  }, []);

  // Quick Find: tekan F (di luar kolom teks / dialog) untuk fokus pencarian sidebar.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'f' && e.key !== 'F') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (isTypingTarget(e.target) || document.querySelector('[data-dialog-root]')) return;
      e.preventDefault();
      if (!isDesktop) setDrawerOpen(true);
      else if (rail) toggleRail();
      requestAnimationFrame(() => requestAnimationFrame(() => findRef.current?.focus()));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isDesktop, rail, toggleRail]);

  // Drawer: Esc menutup.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e) => e.key === 'Escape' && !isTypingTarget(e.target) && setDrawerOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const Active = MODULES.find((m) => m.id === mod).Component;

  return (
    <div className="relative z-[1] flex h-full flex-col lg:flex-row">
      {/* Bar atas untuk layar < 1024px */}
      <header className="brushed-steel flex h-12 shrink-0 items-center gap-2 border-b border-line px-3 lg:hidden">
        <button
          onClick={() => setDrawerOpen(true)}
          aria-label={t('sidebar.open_menu')}
          aria-expanded={drawerOpen}
          className="cursor-pointer rounded-md p-1.5 text-ink-2 transition-colors duration-180 hover:bg-panel-2 hover:text-ink"
        >
          <Menu className="size-5" />
        </button>
        <span className="grid size-6 place-items-center rounded bg-lime-400 font-display text-[10px] font-bold text-forge">In</span>
        <span className="truncate font-display text-sm font-semibold text-ink">{t(`nav.${mod}`)}</span>
      </header>

      {drawerOpen && !isDesktop && <div className="fixed inset-0 z-30 bg-black/60" onClick={() => setDrawerOpen(false)} aria-hidden="true" />}
      <aside
        className={cx(
          'shrink-0 transition-[width,transform] duration-180 ease-out',
          isDesktop ? cx('relative h-full', collapsed ? 'w-16' : 'w-[256px]') : cx('fixed inset-y-0 left-0 z-40 w-[260px] max-w-[85vw]', drawerOpen ? 'translate-x-0' : '-translate-x-full'),
        )}
        aria-hidden={!isDesktop && !drawerOpen ? true : undefined}
        inert={!isDesktop && !drawerOpen ? true : undefined}
      >
        <Sidebar
          route={route}
          navigate={navigate}
          rail={collapsed}
          onToggleRail={toggleRail}
          drawer={!isDesktop}
          onClose={isDesktop ? undefined : () => setDrawerOpen(false)}
          findRef={findRef}
        />
      </aside>
      <main ref={mainRef} className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
        {roleError && (
          <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-[13px] text-amber-100 sm:px-8">
            <span className="min-w-0 flex-1 basis-64">{t('auth.role_error')}</span>
            <Button size="sm" onClick={retryRole}>{t('submissions.retry')}</Button>
          </div>
        )}
        <Suspense fallback={<div className="p-8 font-mono text-xs text-ink-4">…</div>}>
          {redirectTo ? null : blocked ? (
            <AdminAccessRequired moduleLabel={t(`nav.${mod}`)} navigate={navigate} />
          ) : (
            <Active fontId={fontId} view={view} navigate={navigate} />
          )}
        </Suspense>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <HoloProvider>
        {/* Latar dark metal & spotlight (fixed, pointer-events: none) — juga di belakang layar login. */}
        <HoloBackdrop />
        <MetalPointer />
        <ToastProvider>
          {/* Tanpa sesi login aktif, semua rute dialihkan ke layar Cover & Login Admin. */}
          <div className="relative z-[1] flex h-full flex-col">
            <UpdateNotice />
            <div className="min-h-0 flex-1">
              <AdminLoginGate>
                <Shell />
              </AdminLoginGate>
            </div>
          </div>
        </ToastProvider>
      </HoloProvider>
    </I18nProvider>
  );
}
