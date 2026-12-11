import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cloud,
  HardDrive,
  CloudUpload,
  CloudDownload,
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
} from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { useToast } from '../Toaster.jsx';
import { Button, Card, cx, fmtBytes } from '../ui.jsx';
import { useStorageStatus, useLocalQuota, useStorageAccess } from '../../hooks/useCloudStorage.js';
import { clearRuntime } from '../../services/fontRuntime.js';
import {
  ASSET_EXTENSIONS,
  ROOTS,
  WORKSPACE_PATH,
  pushWorkspace,
  pullWorkspace,
  remoteWorkspaceInfo,
  setAutoSync,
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

/**
 * Badge status backend: "Cloud Storage: Supabase Connected" / "Cloud Storage: Local Fallback".
 * `compact` = titik + label pendek (sidebar mode rail).
 */
export function StorageStatusBadge({ compact = false, onClick }) {
  const { t, fmtDateTime } = useI18n();
  const s = useStorageStatus();
  const cloud = s.backend === 'SUPABASE';
  const Icon = cloud ? Cloud : HardDrive;
  const title = `${t(`storage.badge_${s.backend}`)}${cloud ? ` · ${s.bucket} · ${t('storage.last_sync')}: ${s.lastSyncAt ? fmtDateTime(s.lastSyncAt) : t('storage.never')}` : ''}`;
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={title}
      aria-label={title}
      className={cx(
        'inline-flex min-w-0 items-center gap-1.5 rounded-md font-mono ring-1 ring-inset',
        compact ? 'px-1 py-0.5 text-[8.5px]' : 'px-2 py-1 text-[10.5px]',
        onClick && 'cursor-pointer transition-colors duration-180 hover:bg-steel-2',
        cloud ? 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/30' : 'bg-steel text-ink-3 ring-line-strong',
        s.lastError && 'ring-rose-400/40',
      )}
    >
      {s.busy ? <Loader2 className="size-3 shrink-0 animate-spin" aria-hidden="true" /> : <Icon className="size-3 shrink-0" aria-hidden="true" />}
      <span className="truncate">{compact ? t(`storage.badge_short_${s.backend}`) : t(`storage.badge_${s.backend}`)}</span>
      {s.lastError && <AlertTriangle className="size-3 shrink-0 text-rose-300" aria-hidden="true" />}
    </Tag>
  );
}

/** Panel Storage & Sync — status backend, Sync Now / Pull from Cloud, backup cloud. */
export function StorageSyncCard({ className }) {
  const { t, fmtDateTime } = useI18n();
  const toast = useToast();
  const errText = useStorageError();
  const s = useStorageStatus();
  const quota = useLocalQuota();
  const access = useStorageAccess();
  const cloud = s.backend === 'SUPABASE';
  const [remote, setRemote] = useState(undefined); // undefined = belum dimuat, null = tidak ada
  const [backups, setBackups] = useState(null);

  const canPush = access.can('sync_push', WORKSPACE_PATH);
  const canReplace = access.can('pull_replace', WORKSPACE_PATH);
  const canBackup = access.can('backup_write', ROOTS.backups);

  const refresh = useCallback(async () => {
    if (!cloud) return;
    try {
      setRemote(await remoteWorkspaceInfo());
    } catch {
      setRemote(null);
    }
    if (canBackup) setBackups(await listCloudBackups().catch(() => []));
  }, [cloud, canBackup]);

  useEffect(() => {
    refresh();
  }, [refresh, s.lastSyncAt]);

  async function act(fn, ok) {
    try {
      const res = await fn();
      if (ok) toast(ok(res), 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
    refresh();
  }

  const syncNow = () => act(pushWorkspace, (at) => t('storage.sync_done', { time: fmtDateTime(at) }));
  const pullMerge = () => act(() => pullWorkspace({ mode: 'merge' }).then(afterPull), (n) => t('storage.pull_done', { n }));
  const pullReplace = () => {
    if (!window.confirm(t('storage.pull_replace_confirm'))) return;
    act(() => pullWorkspace({ mode: 'replace' }).then(afterPull), (n) => t('storage.pull_done', { n }));
  };
  const backupNow = () => act(saveCloudBackup, (path) => t('storage.backup_done', { name: path.split('/').pop() }));

  return (
    <Card title={t('storage.title')} icon={cloud ? Cloud : HardDrive} actions={<StorageStatusBadge />} className={className}>
      <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        <Row label={t('storage.backend_label')} value={t(`storage.backend_${s.backend}`)} />
        <Row label={t('storage.bucket_label')} value={cloud ? s.bucket : '—'} mono />
        {cloud && <Row label={t('storage.host_label')} value={s.host} mono />}
        <Row label={t('storage.last_sync')} value={s.lastSyncAt ? fmtDateTime(s.lastSyncAt) : t('storage.never')} />
        <Row label={t('storage.last_pull')} value={s.lastPullAt ? fmtDateTime(s.lastPullAt) : t('storage.never')} />
        {cloud && (
          <Row
            label={t('storage.remote_snapshot')}
            value={remote === undefined ? '…' : remote ? `${fmtDateTime(remote.updatedAt)} · ${fmtBytes(remote.size)}` : t('storage.remote_none')}
          />
        )}
      </dl>

      {s.issue && (
        <p className={cx('mt-3 flex items-start gap-1.5 text-xs', s.issue === 'NOT_CONFIGURED' ? 'text-ink-3' : 'text-rose-300')}>
          <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {t(`storage.issue_${s.issue}`)}
        </p>
      )}
      {quota && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-300">
          <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {t(cloud ? 'storage.quota_cloud' : 'storage.quota_local')}
        </p>
      )}
      {s.lastError && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-rose-300" role="alert">
          <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {t('storage.last_error', { error: t(`storage.err_${s.lastError}`) })}
        </p>
      )}

      {cloud && (
        <>
          <div className="mt-4 flex flex-wrap gap-2">
            {canPush ? (
              <Button size="sm" variant="accent" onClick={syncNow} disabled={!!s.busy} title={t('storage.sync_now_hint')}>
                {s.busy === 'push' ? <Loader2 className="size-3.5 animate-spin" /> : <CloudUpload className="size-3.5" />} {t(s.busy === 'push' ? 'storage.syncing' : 'storage.sync_now')}
              </Button>
            ) : (
              <LockedButton label={t('storage.sync_now')} />
            )}
            <Button size="sm" onClick={pullMerge} disabled={!!s.busy || !remote} title={t('storage.pull_hint')}>
              {s.busy === 'pull' ? <Loader2 className="size-3.5 animate-spin" /> : <CloudDownload className="size-3.5" />} {t(s.busy === 'pull' ? 'storage.pulling' : 'storage.pull')}
            </Button>
            {canReplace ? (
              <Button size="sm" variant="danger" onClick={pullReplace} disabled={!!s.busy || !remote} title={t('storage.pull_replace_hint')}>
                <History className="size-3.5" /> {t('storage.pull_replace')}
              </Button>
            ) : (
              <LockedButton label={t('storage.pull_replace')} />
            )}
            <Button size="sm" variant="ghost" onClick={refresh} disabled={!!s.busy} title={t('storage.refresh')} aria-label={t('storage.refresh')}>
              <RefreshCw className="size-3.5" />
            </Button>
          </div>
          {canPush && (
            <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs text-ink-2">
              <input type="checkbox" checked={s.autoSync} onChange={(e) => setAutoSync(e.target.checked)} className="mt-0.5 size-4 accent-lime-400" />
              <span>
                {t('storage.autosync')}
                <span className="block text-[11px] text-ink-4">{t('storage.autosync_hint')}</span>
              </span>
            </label>
          )}

          {canBackup && <CloudBackups backups={backups} busy={s.busy} onBackup={backupNow} onChanged={refresh} />}
        </>
      )}

      <p className="mt-4 text-[11px] text-ink-4">{t(cloud ? (access.role === 'admin' ? 'storage.note_admin' : 'storage.note_team') : 'storage.note_local')}</p>
    </Card>
  );

  function afterPull(summary) {
    clearRuntime();
    return Object.values(summary ?? {}).reduce((a, n) => a + n, 0);
  }
}

function Row({ label, value, mono = false }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line-soft py-1.5">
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
