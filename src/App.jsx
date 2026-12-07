import { useEffect, useRef, useState } from 'react';
import { Gauge, LibraryBig, GitBranch, Megaphone, MessagesSquare, Download, Upload, RotateCcw } from 'lucide-react';
import storage from './services/storageService.js';
import { fontBinaryStore } from './services/fontBinaryStore.js';
import { seedData } from './data/seedFonts.js';
import { ToastProvider, useToast } from './components/Toaster.jsx';
import { cx } from './components/ui.jsx';
import { useEntity } from './hooks/useStore.js';
import ControlRoom from './modules/ControlRoom.jsx';
import FontCatalog from './modules/FontCatalog.jsx';
import TrackingLog from './modules/TrackingLog.jsx';
import MarketingKit from './modules/MarketingKit.jsx';
import SharedNotes from './modules/SharedNotes.jsx';

storage.seedIfEmpty(seedData);

const MODULES = [
  { id: 'control', n: 1, label: 'Control Room & Analytics', icon: Gauge, Component: ControlRoom },
  { id: 'catalog', n: 2, label: 'Font Catalog & Lab Inspector', icon: LibraryBig, Component: FontCatalog },
  { id: 'tracking', n: 3, label: 'Tracking & Release Log', icon: GitBranch, Component: TrackingLog },
  { id: 'marketing', n: 4, label: 'Marketing Kit & Copy Hub', icon: Megaphone, Component: MarketingKit },
  { id: 'notes', n: 5, label: 'Shared Notes & Handover', icon: MessagesSquare, Component: SharedNotes },
];

function readHash() {
  const [mod, fontId] = window.location.hash.replace(/^#\/?/, '').split('/');
  return { mod: MODULES.some((m) => m.id === mod) ? mod : 'control', fontId: fontId || null };
}

function Shell() {
  const [{ mod, fontId }, setRoute] = useState(readHash);
  const notes = useEntity('handover_notes');
  const openAlerts = notes.filter((n) => n.type === 'QC_ALERT' && !n.resolved).length;
  const importRef = useRef(null);
  const toast = useToast();

  useEffect(() => {
    const onHash = () => setRoute(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = (nextMod, nextFont = null) => {
    window.location.hash = `/${nextMod}${nextFont ? `/${nextFont}` : ''}`;
  };

  async function onImport(file) {
    if (!file) return;
    try {
      const summary = storage.importBackup(await file.text(), { mode: 'replace' });
      toast(`Backup dipulihkan: ${Object.entries(summary).map(([k, v]) => `${k} ${v}`).join(', ')}`, 'success');
    } catch (e) {
      toast(e.message, 'error');
    }
    importRef.current.value = '';
  }

  async function onReset() {
    if (!window.confirm('Hapus semua data lokal (termasuk file font yang tersimpan) dan kembalikan data contoh?')) return;
    storage.resetAll();
    await fontBinaryStore.clear();
    storage.seedIfEmpty(seedData);
    toast('Data lokal direset ke data contoh.', 'info');
  }

  const Active = MODULES.find((m) => m.id === mod).Component;

  return (
    <div className="flex h-full">
      <aside className="flex w-64 shrink-0 flex-col bg-zinc-950 text-zinc-300">
        <div className="flex items-center gap-3 px-5 pt-6 pb-5">
          <div className="grid size-9 place-items-center rounded-lg bg-lime-400 font-black text-zinc-950">In</div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-white">Inviline</p>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-500">Foundry OS · v0.1</p>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 px-3">
          {MODULES.map(({ id, n, label, icon: Icon }) => (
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
              <span className="flex-1 leading-tight">{label}</span>
              {id === 'notes' && openAlerts > 0 && (
                <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-semibold text-white">{openAlerts}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="space-y-1 border-t border-zinc-800 p-3">
          <p className="px-2 pb-1 font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-600">Data lokal</p>
          <button onClick={() => storage.downloadBackup()} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-zinc-900 hover:text-white">
            <Download className="size-3.5" /> Export backup JSON
          </button>
          <button onClick={() => importRef.current?.click()} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-zinc-900 hover:text-white">
            <Upload className="size-3.5" /> Import backup JSON
          </button>
          <button onClick={onReset} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-zinc-500 hover:bg-zinc-900 hover:text-rose-300">
            <RotateCcw className="size-3.5" /> Reset ke data contoh
          </button>
          <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={(e) => onImport(e.target.files[0])} />
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <Active fontId={fontId} navigate={navigate} />
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}
