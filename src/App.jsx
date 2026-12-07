import { useEffect, useRef, useState } from 'react';
import { Gauge, LibraryBig, GitBranch, Megaphone, MessagesSquare, Download, Upload, RotateCcw, Languages } from 'lucide-react';
import storage from './services/storageService.js';
import { fontBinaryStore } from './services/fontBinaryStore.js';
import { clearRuntime } from './services/fontRuntime.js';
import { seedData } from './data/seedFonts.js';
import { ToastProvider, useToast } from './components/Toaster.jsx';
import { I18nProvider, useI18n, LANGS } from './i18n/index.jsx';
import { cx } from './components/ui.jsx';
import { useEntity } from './hooks/useStore.js';
import ControlRoom from './modules/ControlRoom.jsx';
import FontCatalog from './modules/FontCatalog.jsx';
import TrackingLog from './modules/TrackingLog.jsx';
import MarketingKit from './modules/MarketingKit.jsx';
import SharedNotes from './modules/SharedNotes.jsx';

// Data lokal lama (skema v1) dinaikkan dulu, baru seed bila masih kosong.
storage.migrateIfNeeded();
storage.seedIfEmpty(seedData);

const MODULES = [
  { id: 'control', n: 1, icon: Gauge, Component: ControlRoom },
  { id: 'catalog', n: 2, icon: LibraryBig, Component: FontCatalog },
  { id: 'tracking', n: 3, icon: GitBranch, Component: TrackingLog },
  { id: 'marketing', n: 4, icon: Megaphone, Component: MarketingKit },
  { id: 'notes', n: 5, icon: MessagesSquare, Component: SharedNotes },
];

function readHash() {
  const [mod, fontId, view] = window.location.hash.replace(/^#\/?/, '').split('/');
  return { mod: MODULES.some((m) => m.id === mod) ? mod : 'control', fontId: fontId || null, view: view || null };
}

export function LanguageSwitcher({ className }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div className={cx('flex items-center gap-2', className)} role="group" aria-label={t('lang.label')}>
      <Languages className="size-3.5 text-zinc-500" />
      <div className="flex rounded-md bg-zinc-900 p-0.5 ring-1 ring-zinc-800">
        {LANGS.map((l) => (
          <button
            key={l}
            onClick={() => setLang(l)}
            aria-pressed={lang === l}
            title={t(`lang.${l}`)}
            className={cx('rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase', lang === l ? 'bg-lime-400 text-zinc-950' : 'text-zinc-400 hover:text-white')}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

function Shell() {
  const [route, setRoute] = useState(readHash);
  const { mod, fontId, view } = route;
  const notes = useEntity('handover_notes');
  const openAlerts = notes.filter((n) => n.type === 'QC_ALERT' && !n.resolved).length;
  const importRef = useRef(null);
  const toast = useToast();
  const { t, tError } = useI18n();

  useEffect(() => {
    const onHash = () => setRoute(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.title = `${t(`nav.${mod}`)} · Inviline Foundry OS`;
  }, [mod, t]);

  const navigate = (nextMod, nextFont = null, nextView = null) => {
    window.location.hash = `/${nextMod}${nextFont ? `/${nextFont}` : nextView ? '/-' : ''}${nextView ? `/${nextView}` : ''}`;
  };

  async function onImport(file) {
    if (!file) return;
    try {
      const summary = storage.importBackup(await file.text(), { mode: 'replace' });
      clearRuntime();
      toast(t('backup.restored', { summary: Object.entries(summary).map(([k, v]) => `${k} ${v}`).join(', ') }), 'success');
    } catch (e) {
      toast(e instanceof SyntaxError ? t('errors.BACKUP_INVALID') : tError(e), 'error');
    }
    importRef.current.value = '';
  }

  async function onReset() {
    if (!window.confirm(t('backup.reset_confirm'))) return;
    storage.resetAll();
    await fontBinaryStore.clear();
    clearRuntime();
    storage.seedIfEmpty(seedData);
    toast(t('backup.reset_done'), 'info');
  }

  const Active = MODULES.find((m) => m.id === mod).Component;

  return (
    <div className="flex h-full">
      <aside className="flex w-64 shrink-0 flex-col bg-zinc-950 text-zinc-300">
        <div className="flex items-center gap-3 px-5 pt-6 pb-4">
          <div className="grid size-9 place-items-center rounded-lg bg-lime-400 font-black text-zinc-950">In</div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-white">Inviline</p>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-500">Foundry OS · v0.2</p>
          </div>
        </div>
        <LanguageSwitcher className="px-5 pb-4" />
        <nav className="flex-1 space-y-0.5 px-3">
          {MODULES.map(({ id, n, icon: Icon }) => (
            <button
              key={id}
              onClick={() => navigate(id)}
              className={cx(
                'group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] transition-colors',
                mod === id ? 'bg-zinc-800 text-white' : 'hover:bg-zinc-900 hover:text-white',
              )}
            >
              <span className={cx('font-mono text-[10px]', mod === id ? 'text-lime-400' : 'text-zinc-600')}>{n}</span>
              <Icon className={cx('size-4 shrink-0', mod === id ? 'text-lime-400' : 'text-zinc-500 group-hover:text-zinc-300')} />
              <span className="flex-1 leading-tight">{t(`nav.${id}`)}</span>
              {id === 'notes' && openAlerts > 0 && <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-semibold text-white">{openAlerts}</span>}
            </button>
          ))}
        </nav>
        <div className="space-y-1 border-t border-zinc-800 p-3">
          <p className="px-2 pb-1 font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-600">{t('backup.section')}</p>
          <button onClick={() => storage.downloadBackup()} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-zinc-900 hover:text-white">
            <Download className="size-3.5" /> {t('backup.export')}
          </button>
          <button onClick={() => importRef.current?.click()} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-zinc-900 hover:text-white">
            <Upload className="size-3.5" /> {t('backup.import')}
          </button>
          <button onClick={onReset} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-zinc-500 hover:bg-zinc-900 hover:text-rose-300">
            <RotateCcw className="size-3.5" /> {t('backup.reset')}
          </button>
          <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={(e) => onImport(e.target.files[0])} />
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <Active fontId={fontId && fontId !== '-' ? fontId : null} view={view} navigate={navigate} />
      </main>
    </div>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </I18nProvider>
  );
}
