import { useRef, useState } from 'react';
import { FileDown, FileUp, PackageOpen, AlertTriangle, LockKeyhole } from 'lucide-react';
import { useAccess } from '../hooks/useAuth.js';
import { useEntity } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { useToast } from './Toaster.jsx';
import Dialog from './Dialog.jsx';
import { Button, Card, cx } from './ui.jsx';
import {
  WORKSPACE_SECTIONS,
  WORKSPACE_FILE_LIMIT,
  downloadWorkspace,
  workspaceCounts,
  planWorkspaceImport,
  applyWorkspaceImport,
} from '../services/workspaceService.js';

/**
 * Ekspor / impor paket JSON terpadu data modul tambahan (Coverage, Checklist,
 * Listing, Ledger, Trend Radar, tinjauan Kanibalisasi). Impor selalu lewat
 * pratinjau: hitungan perubahan & duplikat per bagian, bagian bisa dipilih.
 */
export function WorkspaceSyncButtons({ size = 'sm' }) {
  const { t } = useI18n();
  const access = useAccess();
  // Export/import paket modul = aksi khusus admin; peran tim melihat tombol nonaktif bergembok.
  if (!access.can('workspace_sync'))
    return (
      <Button size={size} variant="ghost" disabled title={t('access.action_locked', { action: t('access.action_workspace_sync') })}>
        <LockKeyhole className="size-3.5" aria-hidden="true" /> {t('access.action_workspace_sync')} · {t('access.admin_only')}
      </Button>
    );
  return <WorkspaceSyncControls size={size} />;
}

function WorkspaceSyncControls({ size }) {
  const { t } = useI18n();
  const toast = useToast();
  const fonts = useEntity('fonts');
  const kits = useEntity('marketing_kits');
  const fileRef = useRef(null);
  const [plan, setPlan] = useState(null);
  const [picked, setPicked] = useState(WORKSPACE_SECTIONS);

  function exportNow() {
    const data = downloadWorkspace(fonts, kits);
    const c = workspaceCounts(data);
    const total = Object.values(c).reduce((a, n) => a + n, 0);
    toast(total ? t('workspace.export_done', { fonts: data.fonts.length, trends: c.trends }) : t('workspace.export_empty'), total ? 'success' : 'info');
  }

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > WORKSPACE_FILE_LIMIT) throw Object.assign(new Error('too large'), { code: 'IMPORT_SIZE' });
      const next = planWorkspaceImport(await file.text(), fonts, kits);
      const incoming = next.total + next.dupes;
      if (!incoming) throw Object.assign(new Error('empty'), { code: 'IMPORT_EMPTY' });
      setPicked(WORKSPACE_SECTIONS.filter((s) => next.sections[s].changes > 0));
      setPlan({ ...next, fileName: file.name });
    } catch (err) {
      toast(t(`workspace.err_${err.code ?? 'IMPORT_JSON'}`), 'error');
    }
  }

  function confirm() {
    const written = applyWorkspaceImport(plan, picked);
    toast(written ? t('workspace.import_done', { n: written }) : t('workspace.import_nothing'), written ? 'success' : 'info');
    setPlan(null);
  }

  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const selectedChanges = plan ? picked.reduce((a, s) => a + plan.sections[s].changes, 0) : 0;

  return (
    <>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={onFile} />
      <Button size={size} variant="ghost" onClick={() => fileRef.current?.click()} title={t('workspace.import_hint')}>
        <FileUp className="size-3.5" aria-hidden="true" /> {t('workspace.import')}
      </Button>
      <Button size={size} onClick={exportNow} disabled={!fonts.length} title={t('workspace.export_hint')}>
        <FileDown className="size-3.5" aria-hidden="true" /> {t('workspace.export')}
      </Button>
      {plan && (
        <Dialog
          open
          size="md"
          title={t('workspace.import_title')}
          onClose={() => setPlan(null)}
          footer={
            <>
              <Button size="sm" variant="ghost" onClick={() => setPlan(null)}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" variant="accent" onClick={confirm} disabled={!selectedChanges}>
                <FileUp className="size-3.5" aria-hidden="true" /> {t('workspace.import_confirm', { n: selectedChanges })}
              </Button>
            </>
          }
        >
          <p className="font-mono text-xs break-all text-ink-3">{plan.fileName}</p>
          <p className="mt-2 text-sm text-ink-2">{t('workspace.import_pick')}</p>
          <ul className="mt-3 divide-y divide-line-soft rounded-lg border border-line bg-panel-2">
            {WORKSPACE_SECTIONS.map((id) => {
              const s = plan.sections[id];
              const none = !s.changes;
              return (
                <li key={id}>
                  <label className={cx('flex items-center gap-3 px-3 py-2 text-sm', none ? 'cursor-default text-ink-4' : 'cursor-pointer text-ink-2 hover:bg-steel/50')}>
                    <input type="checkbox" checked={picked.includes(id) && !none} disabled={none} onChange={() => toggle(id)} className="size-4 accent-lime-400" />
                    <span className="min-w-0 flex-1 truncate">{t(`workspace.section_${id}`)}</span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-ink-3">
                      {t('workspace.section_counts', { changes: s.changes, dupes: s.dupes })}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <ul className="mt-3 space-y-1 text-xs">
            {plan.dupes > 0 && <li className="text-ink-3">{t('workspace.import_dupes', { n: plan.dupes })}</li>}
            {plan.mergedBlocks > 0 && <li className="text-ink-3">{t('workspace.import_merged', { n: plan.mergedBlocks })}</li>}
            {plan.skippedFonts > 0 && (
              <li className="flex items-start gap-1.5 text-amber-300">
                <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {t('workspace.import_skipped', { n: plan.skippedFonts })}
              </li>
            )}
            {plan.invalid > 0 && (
              <li className="flex items-start gap-1.5 text-amber-300">
                <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {t('workspace.import_invalid', { n: plan.invalid })}
              </li>
            )}
            {!plan.total && <li className="text-ink-3">{t('workspace.import_nothing')}</li>}
          </ul>
          <p className="mt-3 text-[11px] text-ink-4">{t('workspace.import_merge_note')}</p>
        </Dialog>
      )}
    </>
  );
}

/** Kartu untuk halaman Sistem › Backup & Data. */
export default function WorkspaceSyncCard() {
  const { t } = useI18n();
  return (
    <Card title={t('workspace.title')} icon={PackageOpen} className="xl:col-span-2">
      <p className="text-sm text-ink-3">{t('workspace.hint')}</p>
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {WORKSPACE_SECTIONS.map((id) => (
          <li key={id} className="rounded-full bg-steel px-2 py-0.5 text-[11px] text-ink-2 ring-1 ring-line-strong ring-inset">
            {t(`workspace.section_${id}`)}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <WorkspaceSyncButtons size="md" />
      </div>
      <p className="mt-3 text-[11px] text-ink-4">{t('workspace.separate_note')}</p>
    </Card>
  );
}
