import { lazy, Suspense } from 'react';
import { DatabaseBackup, Settings2, Download, Upload, RotateCcw, Languages, Keyboard, PanelLeft, FileSpreadsheet, Orbit } from 'lucide-react';
import storage from '../services/storageService.js';
import { ENTITY_NAMES, SCHEMA_VERSION } from '../data/schema.js';
import { useI18n, LANGS } from '../i18n/index.jsx';
import { useEntity } from '../hooks/useStore.js';
import { useBackupActions } from '../hooks/useBackupActions.js';
import { PageHeader, Card, Button, cx } from '../components/ui.jsx';
import { StorageSyncCard } from '../components/storage/StorageSync.jsx';
import { useHolo } from '../components/holo/HoloProvider.jsx';
// Paket data modul (Coverage, Checklist, Listing, Ledger, Trend, tinjauan) — dimuat saat panel Backup dibuka.
const WorkspaceSyncCard = lazy(() => import('../components/WorkspaceSync.jsx'));
// Import / Export CSV terstruktur (semua peran; dataset Ledger khusus admin).
const CsvDataPanel = lazy(() => import('../components/csv/CsvDataPanel.jsx'));

/**
 * Modul 7 — Sistem: Pengaturan (bahasa ID / EN), Backup & Data JSON, Import / Export CSV, dan Pintasan.
 * Hanya memakai API publik storageService (list, getPref/setPref, backup).
 */
const TABS = [
  { id: 'settings', icon: Settings2 },
  { id: 'backup', icon: DatabaseBackup },
  { id: 'csv', icon: FileSpreadsheet },
  { id: 'shortcuts', icon: Keyboard },
];

export default function SystemSettings({ view, navigate }) {
  const { t } = useI18n();
  const active = TABS.some((x) => x.id === view) ? view : 'backup';
  return (
    <div>
      <PageHeader index={7} title={t('nav.system')} subtitle={t('system.subtitle')} />
      <div className="space-y-6 p-8">
        <div className="flex w-fit gap-1 rounded-xl border border-line bg-panel p-1" role="tablist">
          {TABS.map(({ id, icon: Icon }) => (
            <button
              key={id}
              role="tab"
              aria-selected={active === id}
              onClick={() => navigate('system', null, id)}
              className={cx('flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors duration-180', active === id ? 'bg-chrome text-forge' : 'text-ink-2 hover:bg-steel')}
            >
              <Icon className="size-4" aria-hidden="true" /> {t(`sidebar.item_${id}`)}
            </button>
          ))}
        </div>
        {active === 'backup' ? (
          <BackupPanel />
        ) : active === 'settings' ? (
          <SettingsPanel />
        ) : active === 'csv' ? (
          <Suspense fallback={null}>
            <CsvDataPanel />
          </Suspense>
        ) : (
          <ShortcutsPanel />
        )}
      </div>
    </div>
  );
}

function EntityCount({ entity }) {
  const rows = useEntity(entity);
  return <span className="font-mono tabular-nums text-ink">{rows.length}</span>;
}

function BackupPanel() {
  const { t, fmtDateTime } = useI18n();
  const backup = useBackupActions();
  const meta = storage.meta?.() ?? null;
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <StorageSyncCard className="xl:col-span-2" />
      <Card title={t('system.actions')} icon={DatabaseBackup}>
        <p className="mb-4 text-sm text-ink-3">{t('system.backup_hint')}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={backup.exportJson}>
            <Download className="size-4" /> {t('backup.export')}
          </Button>
          <Button onClick={backup.pickImport}>
            <Upload className="size-4" /> {t('backup.import')}
          </Button>
          <Button variant="danger" onClick={backup.reset}>
            <RotateCcw className="size-4" /> {t('backup.reset')}
          </Button>
          <input {...backup.inputProps} />
        </div>
        <p className="mt-4 text-[11px] text-ink-4">{t('system.import_note')}</p>
      </Card>
      <Card title={t('system.data_summary')}>
        <dl className="divide-y divide-line-soft text-sm">
          {ENTITY_NAMES.map((e) => (
            <div key={e} className="flex items-center justify-between py-1.5">
              <dt className="font-mono text-xs text-ink-3">{e}</dt>
              <dd>
                <EntityCount entity={e} />
              </dd>
            </div>
          ))}
          <div className="flex items-center justify-between py-1.5">
            <dt className="font-mono text-xs text-ink-3">schema_version</dt>
            <dd className="font-mono text-ink">{SCHEMA_VERSION}</dd>
          </div>
          {(meta?.initialized_at || meta?.seeded_at) && (
            <div className="flex items-center justify-between py-1.5">
              <dt className="font-mono text-xs text-ink-3">initialized_at</dt>
              <dd className="font-mono text-xs text-ink-2">{fmtDateTime(meta.initialized_at || meta.seeded_at)}</dd>
            </div>
          )}
        </dl>
      </Card>
      <Suspense fallback={null}>
        <WorkspaceSyncCard />
      </Suspense>
    </div>
  );
}

function SettingsPanel() {
  const { t, lang, setLang } = useI18n();
  return (
    <div className="max-w-xl space-y-6">
      <HoloCard />
      <Card title={t('lang.label')} icon={Languages}>
        <p className="mb-3 text-sm text-ink-3">{t('system.lang_hint')}</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('lang.label')}>
          {LANGS.map((l) => (
            <button
              key={l}
              role="radio"
              aria-checked={lang === l}
              onClick={() => setLang(l)}
              className={cx(
                'flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-left',
                lang === l ? 'border-line-bright bg-steel-2 text-ink' : 'border-line bg-panel-2 text-ink-2 hover:border-line-strong hover:text-ink',
              )}
            >
              <span className={cx('rounded px-1.5 font-mono text-[11px] font-semibold uppercase', lang === l ? 'bg-lime-400 text-forge' : 'bg-forge text-ink-3 ring-1 ring-line')}>{l}</span>
              <span className="text-sm">{t(`lang.${l}`)}</span>
            </button>
          ))}
        </div>
      </Card>
      {/* Status Storage & Sync juga terlihat oleh peran tim (aksi destruktif tetap khusus admin). */}
      <StorageSyncCard />
    </div>
  );
}

/**
 * Sakelar mode Hologram 3D / efek berat. Preferensi lokal `holo_mode` (ikut backup JSON).
 * Status di bawah sakelar menjelaskan apa yang benar-benar berjalan di perangkat ini.
 */
function HoloCard() {
  const { t } = useI18n();
  const holo = useHolo();
  const on = holo.enabled;
  const rows = [
    {
      key: 'scene',
      label: t('holo.status_scene'),
      value: holo.scene3d ? t('holo.scene_live') : t('holo.scene_static'),
      live: holo.scene3d,
      note: !on ? null : holo.powerSave ? t('holo.reason_power') : !holo.webgl ? t('holo.reason_webgl') : null,
    },
    { key: 'glass', label: t('holo.status_glass'), value: holo.fx === 'holo' ? t('holo.glass_blur') : t('holo.glass_flat'), live: holo.fx === 'holo' },
    {
      key: 'motion',
      label: t('holo.status_motion'),
      value: holo.motion === 'full' ? t('holo.motion_full') : t('holo.motion_reduced'),
      live: holo.motion === 'full',
      note: on && holo.reduced ? t('holo.reason_reduced') : null,
    },
  ];
  return (
    <Card title={t('holo.title')} icon={Orbit}>
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm text-ink-3">{t('holo.hint')}</p>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={t('holo.switch')}
          onClick={() => holo.setEnabled(!on)}
          className="group flex shrink-0 cursor-pointer items-center gap-2.5 rounded-full py-1 pr-1 pl-3 text-xs font-medium text-ink-2 ring-1 ring-line-strong hover:text-ink hover:ring-line-bright"
        >
          <span>{on ? t('holo.on') : t('holo.off')}</span>
          <span
            className={cx(
              'relative h-6 w-11 rounded-full ring-1 ring-inset transition-colors duration-180',
              on ? 'bg-lime-400/20 ring-lime-400/60' : 'bg-field ring-line-strong',
            )}
            aria-hidden="true"
          >
            <span
              className={cx(
                'absolute top-1 left-1 size-4 rounded-full transition-[transform,background-color,box-shadow] duration-200',
                on ? 'translate-x-5 bg-lime-400 shadow-[0_0_12px_rgb(163_230_53/0.8)]' : 'bg-steel-4',
              )}
            />
          </span>
        </button>
      </div>
      <dl className="mt-4 divide-y divide-line-soft rounded-lg bg-panel-2 px-3 ring-1 ring-line-soft">
        {rows.map((r) => (
          <div key={r.key} className="py-2">
            <div className="flex items-center justify-between gap-3 text-sm">
              <dt className="text-ink-3">{r.label}</dt>
              <dd className="flex items-center gap-2 text-ink">
                <span className={cx('size-1.5 rounded-full', r.live ? 'bg-neon shadow-[0_0_8px_var(--color-neon)]' : 'bg-steel-4')} aria-hidden="true" />
                {r.value}
              </dd>
            </div>
            {r.note && <p className="mt-1 text-[11.5px] leading-snug text-amber-200/90">{r.note}</p>}
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[11px] text-ink-4">{t('holo.saved_note')}</p>
    </Card>
  );
}

function ShortcutsPanel() {
  const { t } = useI18n();
  return (
    <div className="max-w-xl">
      <Card title={t('system.shortcuts')} icon={Keyboard}>
        <ul className="space-y-2 text-sm text-ink-2">
          <li className="flex items-center justify-between gap-3">
            <span>{t('sidebar.find_shortcut')}</span>
            <kbd className="rounded border border-line-strong bg-steel px-1.5 font-mono text-[11px] text-ink-2">F</kbd>
          </li>
          <li className="flex items-center justify-between gap-3">
            <span>{t('system.shortcut_nav')}</span>
            <kbd className="rounded border border-line-strong bg-steel px-1.5 font-mono text-[11px] text-ink-2">↑ ↓ ↵</kbd>
          </li>
          <li className="flex items-center justify-between gap-3">
            <span>{t('system.shortcut_escape')}</span>
            <kbd className="rounded border border-line-strong bg-steel px-1.5 font-mono text-[11px] text-ink-2">Esc</kbd>
          </li>
        </ul>
        <p className="mt-4 flex items-start gap-2 text-[11px] text-ink-4">
          <PanelLeft className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {t('system.sidebar_hint')}
        </p>
      </Card>
    </div>
  );
}
