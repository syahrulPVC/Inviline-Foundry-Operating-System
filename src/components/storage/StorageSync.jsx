import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cloud,
  HardDrive,
  CloudUpload,
  RefreshCw,
  Loader2,
  LockKeyhole,
  AlertTriangle,
  Archive,
  Download,
  Trash2,
  Upload,
  History,
  FolderArchive,
  Database,
  DatabaseZap,
  Save,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { useToast } from '../Toaster.jsx';
import { Button, Card, cx, fmtBytes } from '../ui.jsx';
import { useStorageStatus, useLocalQuota, useStorageAccess, useRealtimeStatus } from '../../hooks/useCloudStorage.js';
import { clearRuntime } from '../../services/fontRuntime.js';
import {
  ASSET_EXTENSIONS,
  ROOTS,
  saveCloudBackup,
  listCloudBackups,
  restoreCloudBackup,
  listAssets,
  uploadAsset,
  saveAssetAs,
  deleteAssets,
  validateAsset,
  safeName,
} from '../../lib/foundryStorage.js';
import { flushNow, resyncNow, runLegacyMigration } from '../../lib/realtimeSync.js';

/** Terjemahkan error storage (kode `storage.err_*`, fallback ke tError). */
function useStorageError() {
  const { t, tError } = useI18n();
  return (e) => (e?.code && t(`storage.err_${e.code}`) !== `storage.err_${e.code}` ? t(`storage.err_${e.code}`) : tError(e));
}

/** Tombol nonaktif bergembok untuk aksi yang dibatasi peran. */
function LockedButton({ label, size = 'sm' }) {
  const { t } = useI18n();
  return (
    <Button size={size} variant="ghost" disabled title={t('access.action_locked', { action: label })}>
      <LockKeyhole className="size-3.5" aria-hidden="true" /> {label} · {t('access.admin_only')}
    </Button>
  );
}

/** Warna badge per status Real-Time Database. */
const STATE_TONE = {
  OFF: 'bg-steel text-ink-3 ring-line-strong',
  CONNECTING: 'bg-sky-400/10 text-sky-300 ring-sky-400/30',
  SYNCING: 'bg-sky-400/10 text-sky-300 ring-sky-400/30',
  LIVE: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/30',
  OFFLINE: 'bg-amber-400/10 text-amber-300 ring-amber-400/30',
  ERROR: 'bg-rose-500/10 text-rose-300 ring-rose-400/40',
};

/**
 * Badge status Real-Time Database: "Real-Time: Live" / "Offline" / … / "Lokal (Fallback)".
 * `compact` = label pendek (sidebar mode rail). Titik berdenyut saat Live.
 */
export function StorageStatusBadge({ compact = false, onClick }) {
  const { t, fmtDateTime } = useI18n();
  const rt = useRealtimeStatus();
  const st = rt.state;
  const busy = st === 'CONNECTING' || st === 'SYNCING';
  const Icon = st === 'OFF' ? HardDrive : st === 'OFFLINE' ? WifiOff : st === 'ERROR' ? ShieldAlert : Database;
  const title = [
    t(`realtime.badge_${st}`),
    rt.configured && rt.host,
    rt.pending ? t('realtime.pending_n', { n: rt.pending }) : rt.configured && t('realtime.pending_none'),
    rt.lastWriteAt && `${t('realtime.last_write')}: ${fmtDateTime(rt.lastWriteAt)}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={title}
      aria-label={title}
      aria-live="polite"
      className={cx(
        'inline-flex min-w-0 items-center gap-1.5 rounded-md font-mono ring-1 ring-inset',
        compact ? 'px-1 py-0.5 text-[8.5px]' : 'px-2 py-1 text-[10.5px]',
        onClick && 'cursor-pointer transition-colors duration-180 hover:bg-steel-2',
        STATE_TONE[st] ?? STATE_TONE.OFF,
      )}
    >
      {busy ? (
        <Loader2 className="size-3 shrink-0 animate-spin" aria-hidden="true" />
      ) : st === 'LIVE' ? (
        <span className="relative flex size-2 shrink-0" aria-hidden="true">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
        </span>
      ) : (
        <Icon className="size-3 shrink-0" aria-hidden="true" />
      )}
      <span className="truncate">{compact ? t(`realtime.badge_short_${st}`) : t(`realtime.badge_${st}`)}</span>
      {!compact && rt.pending > 0 && <span className="shrink-0 tabular-nums opacity-80">· {rt.pending}</span>}
    </Tag>
  );
}

/**
 * Panel Storage & Sync — status Real-Time Database (PostgreSQL + Realtime) dan Storage file
 * biner (bucket), aksi simpan sekarang / muat ulang / migrasi, serta backup cloud (admin).
 */
export function StorageSyncCard({ className }) {
  const { t, fmtDateTime } = useI18n();
  const toast = useToast();
  const errText = useStorageError();
  const s = useStorageStatus();
  const rt = useRealtimeStatus();
  const quota = useLocalQuota();
  const access = useStorageAccess();
  const cloud = s.backend === 'SUPABASE';
  const [backups, setBackups] = useState(null);
  const [busy, setBusy] = useState(null); // 'flush' | 'migrate' | null
  const canBackup = access.can('backup_write', ROOTS.backups);
  const isAdmin = access.role === 'admin';
  const dbBusy = rt.state === 'CONNECTING' || rt.state === 'SYNCING';

  const refresh = useCallback(async () => {
    if (cloud && canBackup) setBackups(await listCloudBackups().catch(() => []));
  }, [cloud, canBackup]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function saveNow() {
    setBusy('flush');
    try {
      await flushNow();
      toast(t('realtime.flush_done'), 'success');
    } finally {
      setBusy(null);
    }
  }

  async function migrate() {
    if (!window.confirm(t('realtime.migrate_confirm'))) return;
    setBusy('migrate');
    try {
      const res = await runLegacyMigration();
      toast(res.found ? t('realtime.migrate_done', { n: res.snapshot }) : t('realtime.migrate_none'), res.found ? 'success' : 'info');
    } catch (e) {
      toast(t(`realtime.err_${e?.code ?? 'UNKNOWN'}`), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function backupNow() {
    try {
      const path = await saveCloudBackup();
      toast(t('storage.backup_done', { name: path.split('/').pop() }), 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
    refresh();
  }

  const role = rt.serverRole ? t(`auth.badge_role_${rt.serverRole}`) : t('realtime.role_none');
  const errKey = (c) => t(`realtime.err_${c}`);

  return (
    <Card title={t('realtime.title')} icon={rt.configured ? DatabaseZap : HardDrive} actions={<StorageStatusBadge />} className={className}>
      {/* ---- Real-Time Database */}
      <section aria-labelledby="rt-db">
        <h4 id="rt-db" className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-ink-3 uppercase">
          <Database className="size-3.5" aria-hidden="true" /> {t('realtime.db_section')}
        </h4>
        <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
          <Row label={t('realtime.state_label')} value={t(`realtime.state_${rt.state}`)} wide />
          {rt.configured && <Row label={t('realtime.project_label')} value={rt.host || '—'} mono />}
          {rt.configured && (
            <Row label={t('realtime.role_label')} value={rt.roleSource ? `${role} · ${t(`realtime.source_${rt.roleSource}`)}` : '…'} />
          )}
          {rt.configured && <Row label={t('realtime.pending_label')} value={rt.pending ? t('realtime.pending_n', { n: rt.pending }) : t('realtime.pending_none')} />}
          {rt.configured && <Row label={t('realtime.last_write')} value={rt.lastWriteAt ? fmtDateTime(rt.lastWriteAt) : t('realtime.never')} />}
          {rt.configured && <Row label={t('realtime.last_event')} value={rt.lastEventAt ? fmtDateTime(rt.lastEventAt) : t('realtime.never')} />}
          {rt.configured && <Row label={t('realtime.hydrated')} value={rt.hydratedAt ? fmtDateTime(rt.hydratedAt) : t('realtime.never')} />}
          {rt.configured && (
            <Row
              label={t('realtime.migration_label')}
              value={`${t(`realtime.migration_${rt.migration}`)}${rt.migrationAt ? ` · ${fmtDateTime(rt.migrationAt)}` : ''}`}
            />
          )}
        </dl>

        {s.issue && (
          <Alert tone={s.issue === 'NOT_CONFIGURED' ? 'muted' : 'error'}>{t(`storage.issue_${s.issue}`)}</Alert>
        )}
        {rt.issue && <Alert tone="error">{errKey(rt.issue)}</Alert>}
        {rt.roleMismatch && <Alert tone="warn">{t('realtime.role_mismatch', { role })}</Alert>}
        {rt.lastError && !rt.issue && (
          <Alert tone={rt.lastError === 'NETWORK' ? 'warn' : 'error'} role="alert">
            {t('realtime.last_error', { error: errKey(rt.lastError), time: rt.lastErrorAt ? fmtDateTime(rt.lastErrorAt) : '—' })}
          </Alert>
        )}

        {rt.configured && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" variant={rt.pending ? 'accent' : 'ghost'} onClick={saveNow} disabled={!rt.pending || dbBusy || busy === 'flush'} title={t('realtime.flush_hint')}>
              {busy === 'flush' ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />} {t('realtime.flush')}
            </Button>
            <Button size="sm" onClick={resyncNow} disabled={dbBusy} title={t('realtime.resync_hint')}>
              {dbBusy ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} {t('realtime.resync')}
            </Button>
            {isAdmin ? (
              <Button size="sm" variant="ghost" onClick={migrate} disabled={rt.state !== 'LIVE' || !!busy} title={t('realtime.migrate_hint')}>
                {busy === 'migrate' ? <Loader2 className="size-3.5 animate-spin" /> : <History className="size-3.5" />} {t('realtime.migrate_again')}
              </Button>
            ) : (
              <LockedButton label={t('realtime.migrate_again')} />
            )}
          </div>
        )}
      </section>

      {/* ---- Storage file biner */}
      <section className="mt-5 border-t border-line-soft pt-4" aria-labelledby="rt-storage">
        <h4 id="rt-storage" className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-ink-3 uppercase">
          {cloud ? <Cloud className="size-3.5" aria-hidden="true" /> : <HardDrive className="size-3.5" aria-hidden="true" />} {t('realtime.storage_section')}
        </h4>
        <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
          <Row label={t('storage.backend_label')} value={t(`storage.backend_${s.backend}`)} />
          <Row label={t('storage.bucket_label')} value={cloud ? s.bucket : '—'} mono />
          <Row label={t('realtime.folders_label')} value={cloud ? 'fonts/ · releases/ · backups/' : t('realtime.folders_local')} mono={cloud} wide />
        </dl>
        {quota && <Alert tone="warn">{t(rt.state === 'LIVE' ? 'storage.quota_cloud' : 'storage.quota_local')}</Alert>}
        {s.lastError && <Alert tone="error">{t('storage.last_error', { error: t(`storage.err_${s.lastError}`) })}</Alert>}
        {canBackup && cloud && <CloudBackups backups={backups} busy={s.busy} onBackup={backupNow} onChanged={refresh} />}
      </section>

      <p className="mt-4 text-[11px] text-ink-4">{t(rt.configured ? 'realtime.note_live' : 'realtime.note_local')}</p>
      {rt.configured && <p className="mt-1 text-[11px] text-ink-4">{t(isAdmin ? 'realtime.note_admin' : 'realtime.note_team')}</p>}
    </Card>
  );
}

function Alert({ tone = 'muted', role, children }) {
  const cls = { muted: 'text-ink-3', warn: 'text-amber-300', error: 'text-rose-300' }[tone];
  return (
    <p className={cx('mt-2 flex items-start gap-1.5 text-xs', cls)} role={role}>
      <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" /> <span>{children}</span>
    </p>
  );
}

function Row({ label, value, mono = false, wide = false }) {
  return (
    <div className={cx('flex items-center justify-between gap-3 border-b border-line-soft py-1.5', wide && 'sm:col-span-2')}>
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className={cx('min-w-0 truncate text-right text-ink-2', mono ? 'font-mono text-xs' : 'text-xs')}>{value}</dd>
    </div>
  );
}

function CloudBackups({ backups, busy, onBackup, onChanged }) {
  const { t, fmtDateTime } = useI18n();
  const toast = useToast();
  const errText = useStorageError();

  async function restore(b) {
    if (!window.confirm(t('storage.restore_confirm', { name: b.name }))) return;
    try {
      const summary = await restoreCloudBackup(b.path);
      clearRuntime();
      toast(t('storage.restore_done', { n: Object.values(summary).reduce((a, n) => a + n, 0) }), 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  }
  async function remove(b) {
    if (!window.confirm(t('storage.delete_confirm', { name: b.name }))) return;
    try {
      await deleteAssets(b.path);
      toast(t('storage.deleted', { name: b.name }), 'info');
    } catch (e) {
      toast(errText(e), 'error');
    }
    onChanged();
  }

  return (
    <section className="mt-5 border-t border-line-soft pt-4" aria-labelledby="cloud-backups">
      <div className="flex items-center justify-between gap-2">
        <h4 id="cloud-backups" className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-ink-3 uppercase">
          <Archive className="size-3.5" aria-hidden="true" /> {t('storage.backups_title')}
        </h4>
        <Button size="sm" onClick={onBackup} disabled={!!busy}>
          {busy === 'backup' ? <Loader2 className="size-3.5 animate-spin" /> : <CloudUpload className="size-3.5" />} {t('storage.backup_cloud')}
        </Button>
      </div>
      {!backups?.length ? (
        <p className="mt-2 text-xs text-ink-4">{backups ? t('storage.backups_empty') : '…'}</p>
      ) : (
        <ul className="mt-2 max-h-56 divide-y divide-line-soft overflow-y-auto rounded-lg border border-line bg-panel-2">
          {backups.map((b) => (
            <li key={b.path} className="flex items-center gap-2 px-3 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[11px] text-ink-2">{b.name}</span>
                <span className="block font-mono text-[10px] text-ink-4">
                  {fmtDateTime(b.updatedAt)} · {fmtBytes(b.size)}
                </span>
              </span>
              <IconBtn icon={Download} label={t('storage.download')} onClick={() => saveAssetAs(b.path).catch((e) => toast(errText(e), 'error'))} />
              <IconBtn icon={History} label={t('storage.restore')} onClick={() => restore(b)} />
              <IconBtn icon={Trash2} label={t('common.delete')} onClick={() => remove(b)} danger />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function IconBtn({ icon: Icon, label, onClick, danger = false, disabled = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={cx(
        'cursor-pointer rounded-md p-1.5 transition-colors duration-180 disabled:cursor-not-allowed disabled:opacity-40',
        danger ? 'text-rose-300 hover:bg-rose-500/15' : 'text-ink-3 hover:bg-steel hover:text-ink',
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
    </button>
  );
}

/**
 * Kartu file aset (paket rilis, spesimen, PDF lisensi, CSV) untuk satu folder bucket.
 * Supabase Storage bila dikonfigurasi; selain itu IndexedDB lokal (hanya browser ini).
 * Upload: admin & tim (tim tanpa menimpa). Hapus/purge: khusus admin.
 */
export function AssetFilesCard({ folder, title, className }) {
  const { t, fmtDateTime } = useI18n();
  const toast = useToast();
  const errText = useStorageError();
  const s = useStorageStatus();
  const access = useStorageAccess();
  const input = useRef(null);
  const [files, setFiles] = useState(null);
  const [busy, setBusy] = useState(false);
  const cloud = s.backend === 'SUPABASE';
  const canUpload = access.can('upload', folder);
  const canDelete = access.can('delete', folder);

  const load = useCallback(() => {
    listAssets(folder)
      .then(setFiles)
      .catch((e) => {
        setFiles([]);
        if (e.code !== 'NOT_FOUND') toast(errText(e), 'error');
      });
    // errText/toast stabil secara fungsi; folder adalah satu-satunya pemicu.
  }, [folder]);

  useEffect(() => {
    setFiles(null);
    load();
  }, [load]);

  async function onFiles(list) {
    if (!list?.length) return;
    setBusy(true);
    for (const file of list) {
      const path = `${folder}/${safeName(file.name)}`;
      try {
        validateAsset(file);
        try {
          await uploadAsset(path, file);
        } catch (e) {
          if (e.code !== 'EXISTS' || !access.can('overwrite', folder)) throw e;
          if (!window.confirm(t('storage.overwrite_confirm', { name: file.name }))) continue;
          await uploadAsset(path, file, { upsert: true });
        }
        toast(t('storage.upload_done', { name: file.name }), 'success');
      } catch (e) {
        toast(`${file.name}: ${e.code === 'EXISTS' ? t('storage.err_EXISTS_TEAM') : errText(e)}`, 'error');
      }
    }
    setBusy(false);
    if (input.current) input.current.value = '';
    load();
  }

  async function remove(f) {
    if (!window.confirm(t('storage.delete_confirm', { name: f.name }))) return;
    try {
      await deleteAssets(f.path);
      toast(t('storage.deleted', { name: f.name }), 'info');
    } catch (e) {
      toast(errText(e), 'error');
    }
    load();
  }

  return (
    <Card
      title={title}
      icon={FolderArchive}
      className={className}
      actions={
        canUpload ? (
          <Button size="sm" onClick={() => input.current?.click()} disabled={busy}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />} {t(busy ? 'storage.uploading' : 'storage.upload')}
          </Button>
        ) : (
          <LockedButton label={t('storage.upload')} />
        )
      }
    >
      <input ref={input} type="file" multiple hidden accept={ASSET_EXTENSIONS.join(',')} onChange={(e) => onFiles([...e.target.files])} />
      <p className="text-xs text-ink-3">{t('storage.files_hint', { ext: ASSET_EXTENSIONS.join(' ') })}</p>
      <p className="mt-1 flex items-center gap-1.5 text-[11px] text-ink-4">
        {cloud ? <Cloud className="size-3" aria-hidden="true" /> : <HardDrive className="size-3" aria-hidden="true" />}
        {cloud ? <span className="font-mono">{`${s.bucket}/${folder}`}</span> : t('storage.files_local_note')}
      </p>
      {files === null ? (
        <p className="mt-3 text-xs text-ink-4">…</p>
      ) : !files.length ? (
        <p className="mt-3 rounded-lg border border-dashed border-line-strong px-3 py-4 text-center text-xs text-ink-4">{t('storage.files_empty')}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line-soft rounded-lg border border-line bg-panel-2">
          {files.map((f) => (
            <li key={f.path} className="flex items-center gap-2 px-3 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[11px] text-ink-2">{f.name}</span>
                <span className="block font-mono text-[10px] text-ink-4">
                  {fmtDateTime(f.updatedAt)} · {fmtBytes(f.size)}
                </span>
              </span>
              <IconBtn icon={Download} label={t('storage.download')} onClick={() => saveAssetAs(f.path).catch((e) => toast(errText(e), 'error'))} />
              {canDelete ? (
                <IconBtn icon={Trash2} label={t('common.delete')} onClick={() => remove(f)} danger />
              ) : (
                <span title={t('access.action_locked', { action: t('storage.action_delete') })} className="p-1.5 text-ink-4">
                  <LockKeyhole className="size-3.5" aria-label={t('access.action_locked', { action: t('storage.action_delete') })} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
