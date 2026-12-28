import { useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  FileDown,
  FileUp,
  FileText,
  LibraryBig,
  Shapes,
  Store,
  ClipboardCheck,
  Landmark,
  Coins,
  LockKeyhole,
  AlertTriangle,
  CloudUpload,
  Table2,
  Info,
} from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { useAccess } from '../../hooks/useAuth.js';
import { useEntity } from '../../hooks/useStore.js';
import { useRealtimeStatus } from '../../hooks/useCloudStorage.js';
import { downloadCsv } from '../../lib/csv.js';
import { useToast } from '../Toaster.jsx';
import Dialog from '../Dialog.jsx';
import { Button, Card, cx } from '../ui.jsx';
import {
  CSV_DATASETS,
  CSV_MODES,
  CSV_EMPTY_POLICIES,
  CSV_ROW_ACTIONS,
  canCsv,
  datasetRows,
  datasetColumns,
  exportDatasetCsv,
  templateCsv,
  planCsvImport,
  applyCsvImport,
  checkCsvFile,
} from '../../services/csvService.js';

/**
 * Sistem › Import / Export CSV — pilih tipe data, ekspor (UTF-8 BOM), unduh template,
 * impor dengan validasi + pratinjau sebelum diterapkan. Dataset Ledger khusus admin;
 * dataset kerja (katalog, style, kanal, listing, rilis) terbuka untuk tim karena setara
 * dengan edit manual di modulnya — impor tidak pernah menghapus data.
 */
const ICONS = { fonts: LibraryBig, styles: Shapes, channels: Store, listing: FileText, releases: ClipboardCheck, licenses: Landmark, royalties: Coins };
const ACTION_TONE = {
  create: 'bg-emerald-500/15 text-emerald-300',
  update: 'bg-sky-500/15 text-sky-300',
  unchanged: 'bg-steel-2 text-ink-3',
  skip: 'bg-amber-500/15 text-amber-300',
  error: 'bg-rose-500/15 text-rose-300',
};
const PAGE = 150;

export default function CsvDataPanel() {
  const { t } = useI18n();
  const access = useAccess();
  const toast = useToast();
  const fonts = useEntity('fonts');
  const kits = useEntity('marketing_kits');
  const releases = useEntity('font_releases_and_xray');
  const rt = useRealtimeStatus();
  const [active, setActive] = useState('fonts');
  const [mode, setMode] = useState('upsert');
  const [empty, setEmpty] = useState('keep');
  const [pending, setPending] = useState(null); // { text, fileName, plan }
  const fileRef = useRef(null);

  const counts = useMemo(() => {
    const data = { fonts, kits, releases };
    // Dataset terkunci (Ledger untuk tim) tidak dihitung sama sekali.
    return Object.fromEntries(CSV_DATASETS.map((d) => [d.id, canCsv(access.role, d.id) ? datasetRows(d.id, data).length : null]));
  }, [fonts, kits, releases, access.role]);

  const allowed = canCsv(access.role, active);
  const err = (e) => t(`csv.err_${e?.code ?? 'NOT_CSV'}`, e?.params);

  function exportNow() {
    try {
      const out = exportDatasetCsv(active);
      downloadCsv(out.fileName, out.text);
      toast(t('csv.export_done', { n: out.count, dataset: t(`csv.ds_${active}`) }), out.count ? 'success' : 'info');
    } catch (e) {
      toast(err(e), 'error');
    }
  }

  function downloadTemplate() {
    try {
      const out = templateCsv(active);
      downloadCsv(out.fileName, out.text);
    } catch (e) {
      toast(err(e), 'error');
    }
  }

  function replan(text, fileName, opts = {}) {
    const plan = planCsvImport(text, { dataset: active, mode, empty, role: access.role, ...opts });
    setPending({ text, fileName, plan });
  }

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      checkCsvFile(file);
      replan(await file.text(), file.name);
    } catch (ex) {
      toast(err(ex), 'error');
    }
  }

  function changeOption(next) {
    if (next.mode) setMode(next.mode);
    if (next.empty) setEmpty(next.empty);
    if (!pending) return;
    try {
      replan(pending.text, pending.fileName, next);
    } catch (ex) {
      toast(err(ex), 'error');
    }
  }

  function apply() {
    try {
      const res = applyCsvImport(pending.text, { dataset: active, mode: pending.plan.mode, empty: pending.plan.empty, role: access.role });
      const c = res.counts;
      toast(
        [t('csv.import_done', { create: c.create, update: c.update, unchanged: c.unchanged, skip: c.skip, error: c.error }), res.written ? syncHint() : null].filter(Boolean).join('\n'),
        res.written ? 'success' : 'info',
      );
      setPending(null);
    } catch (ex) {
      toast(err(ex), 'error');
    }
  }

  /** Pesan lanjutan sesuai status Real-Time Database: tersimpan otomatis / menunggu koneksi / lokal. */
  function syncHint() {
    if (rt.state === 'OFF') return t('csv.sync_local');
    return rt.state === 'LIVE' ? t('csv.sync_realtime') : t('csv.sync_pending');
  }

  return (
    <div className="space-y-6">
      <Card title={t('csv.pick_title')} icon={FileSpreadsheet}>
        <p className="mb-3 text-sm text-ink-3">
          {t('csv.pick_hint')} {t('csv.market_hint')}{' '}
          <a href="#/analytics" className="text-ink underline underline-offset-2">{t('csv.market_link')}</a>
        </p>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" role="radiogroup" aria-label={t('csv.pick_title')}>
          {CSV_DATASETS.map((d) => {
            const Icon = ICONS[d.id] ?? Table2;
            const locked = !canCsv(access.role, d.id);
            const on = active === d.id;
            return (
              <button
                key={d.id}
                role="radio"
                aria-checked={on}
                onClick={() => setActive(d.id)}
                className={cx(
                  'flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors duration-180',
                  on ? 'border-line-bright bg-steel-2 text-ink' : 'border-line bg-panel-2 text-ink-2 hover:border-line-strong hover:text-ink',
                )}
              >
                <Icon className={cx('mt-0.5 size-4 shrink-0', on ? 'text-lime-400' : 'text-ink-3')} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    {t(`csv.ds_${d.id}`)}
                    {locked && <LockKeyhole className="size-3 text-amber-300/80" aria-label={t('access.admin_only')} />}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-ink-4">{t(`csv.ds_${d.id}_hint`)}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-ink-3">{locked ? '—' : counts[d.id]}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {!allowed ? (
        <Card>
          <p className="flex items-start gap-2 text-sm text-amber-300">
            <LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {t('csv.locked', { dataset: t(`csv.ds_${active}`) })}
          </p>
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Card title={t('csv.export_title', { dataset: t(`csv.ds_${active}`) })} icon={FileDown}>
            <p className="mb-4 text-sm text-ink-3">{t('csv.export_hint')}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={exportNow}>
                <FileDown className="size-4" aria-hidden="true" /> {t('csv.export', { n: counts[active] })}
              </Button>
              <Button onClick={downloadTemplate}>
                <FileSpreadsheet className="size-4" aria-hidden="true" /> {t('csv.template')}
              </Button>
            </div>
            <p className="mt-4 text-[11px] text-ink-4">{t('csv.format_note')}</p>
          </Card>

          <Card title={t('csv.import_title', { dataset: t(`csv.ds_${active}`) })} icon={FileUp}>
            <ImportOptions mode={mode} empty={empty} onChange={changeOption} />
            <div className="mt-4 flex flex-wrap gap-2">
              <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={onFile} />
              <Button variant="accent" onClick={() => fileRef.current?.click()}>
                <FileUp className="size-4" aria-hidden="true" /> {t('csv.import_pick')}
              </Button>
            </div>
            <p className="mt-4 text-[11px] text-ink-4">{t('csv.import_note')}</p>
          </Card>

          <ColumnGuide dataset={active} />
        </div>
      )}

      {pending && (
        <PreviewDialog
          pending={pending}
          onOption={changeOption}
          onClose={() => setPending(null)}
          onApply={apply}
          onSwitch={(id) => {
            setActive(id);
            try {
              setPending({ ...pending, plan: planCsvImport(pending.text, { dataset: id, mode: pending.plan.mode, empty: pending.plan.empty, role: access.role }) });
            } catch (ex) {
              toast(err(ex), 'error');
              setPending(null);
            }
          }}
          canSwitch={(id) => canCsv(access.role, id)}
        />
      )}
    </div>
  );
}

function ImportOptions({ mode, empty, onChange, compact = false }) {
  const { t } = useI18n();
  return (
    <div className={cx('grid gap-3', compact ? 'sm:grid-cols-2' : '')}>
      <fieldset>
        <legend className="mb-1.5 text-xs font-medium text-ink-2">{t('csv.mode_label')}</legend>
        <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-panel-2 p-1" role="radiogroup" aria-label={t('csv.mode_label')}>
          {CSV_MODES.map((m) => (
            <button
              key={m}
              role="radio"
              aria-checked={mode === m}
              title={t(`csv.mode_${m}_hint`)}
              onClick={() => onChange({ mode: m })}
              className={cx('cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium', mode === m ? 'bg-chrome text-forge' : 'text-ink-2 hover:bg-steel')}
            >
              {t(`csv.mode_${m}`)}
            </button>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-ink-4">{t(`csv.mode_${mode}_hint`)}</p>
      </fieldset>
      <fieldset>
        <legend className="mb-1.5 text-xs font-medium text-ink-2">{t('csv.empty_label')}</legend>
        <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-panel-2 p-1" role="radiogroup" aria-label={t('csv.empty_label')}>
          {CSV_EMPTY_POLICIES.map((p) => (
            <button
              key={p}
              role="radio"
              aria-checked={empty === p}
              onClick={() => onChange({ empty: p })}
              className={cx('cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium', empty === p ? 'bg-chrome text-forge' : 'text-ink-2 hover:bg-steel')}
            >
              {t(`csv.empty_${p}`)}
            </button>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-ink-4">{t(`csv.empty_${empty}_hint`)}</p>
      </fieldset>
    </div>
  );
}

function ColumnGuide({ dataset }) {
  const { t } = useI18n();
  const cols = datasetColumns(dataset);
  return (
    <Card title={t('csv.columns_title')} icon={Table2} className="xl:col-span-2" bodyClassName="p-0">
      <p className="px-4 pt-3 text-xs text-ink-3">{t('csv.columns_hint')}</p>
      <div className="overflow-x-auto p-4 pt-2">
        <table className="w-full text-left text-xs">
          <thead className="text-ink-4">
            <tr className="border-b border-line-soft">
              <th className="py-1.5 pr-3 font-medium">{t('csv.col_name')}</th>
              <th className="py-1.5 pr-3 font-medium">{t('csv.col_type')}</th>
              <th className="py-1.5 pr-3 font-medium">{t('csv.col_rule')}</th>
              <th className="py-1.5 font-medium">{t('csv.col_values')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {cols.map((c) => (
              <tr key={c.key} className={c.readonly ? 'text-ink-4' : 'text-ink-2'}>
                <td className="py-1.5 pr-3 font-mono">{c.key}</td>
                <td className="py-1.5 pr-3">{t(`csv.type_${c.type}`)}</td>
                <td className="py-1.5 pr-3">
                  <span className="flex flex-wrap gap-1">
                    {c.key_column && <Tag tone="sky">{t('csv.rule_key')}</Tag>}
                    {c.required && <Tag tone="lime">{t('csv.rule_required')}</Tag>}
                    {c.create_only && <Tag tone="steel">{t('csv.rule_create_only')}</Tag>}
                    {c.readonly && <Tag tone="steel">{t('csv.rule_readonly')}</Tag>}
                  </span>
                </td>
                <td className="py-1.5 font-mono text-[11px] break-words text-ink-3">{c.values ? c.values.join(' | ') : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Tag({ tone, children }) {
  const tones = { sky: 'bg-sky-500/15 text-sky-300', lime: 'bg-lime-400/15 text-lime-300', steel: 'bg-steel-2 text-ink-3' };
  return <span className={cx('rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide', tones[tone])}>{children}</span>;
}

function PreviewDialog({ pending, onOption, onClose, onApply, onSwitch, canSwitch }) {
  const { t } = useI18n();
  const { plan, fileName } = pending;
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const c = plan.counts;
  const changes = c.create + c.update;
  const shown = plan.rows.filter((r) => filter === 'all' || r.action === filter);
  const errText = (e) => t(`csv.err_${e.code}`, e.params);

  return (
    <Dialog
      open
      size="xl"
      title={t('csv.preview_title', { dataset: t(`csv.ds_${plan.dataset}`) })}
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-[11px] text-ink-4">{c.error ? t('csv.preview_errors_skipped', { n: c.error }) : t('csv.preview_safe')}</span>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" variant="accent" onClick={onApply} disabled={!changes}>
            <CloudUpload className="size-3.5" aria-hidden="true" /> {t('csv.apply', { n: changes })}
          </Button>
        </>
      }
    >
      <p className="font-mono text-xs break-all text-ink-3">
        {fileName} · {t('csv.delimiter', { d: plan.delimiter === '\t' ? 'TAB' : plan.delimiter })}
      </p>

      <dl className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
        {[
          ['total', c.total, 'text-ink'],
          ['valid', c.valid, 'text-ink'],
          ['create', c.create, 'text-emerald-300'],
          ['update', c.update, 'text-sky-300'],
          ['skip', c.skip + c.unchanged, 'text-amber-300'],
          ['error', c.error, c.error ? 'text-rose-300' : 'text-ink'],
        ].map(([k, n, tone]) => (
          <div key={k} className="rounded-lg border border-line bg-panel-2 px-3 py-2">
            <dt className="text-[11px] text-ink-4">{t(`csv.stat_${k}`)}</dt>
            <dd className={cx('font-display text-xl font-semibold tabular-nums', tone)}>{n}</dd>
          </div>
        ))}
      </dl>

      <ul className="mt-3 space-y-1 text-xs">
        {plan.suggested && plan.suggested !== plan.dataset && (
          <li className="flex flex-wrap items-center gap-2 text-amber-300">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" /> {t('csv.suggest', { dataset: t(`csv.ds_${plan.suggested}`) })}
            {canSwitch(plan.suggested) && (
              <Button size="sm" variant="ghost" onClick={() => onSwitch(plan.suggested)}>
                {t('csv.suggest_switch')}
              </Button>
            )}
          </li>
        )}
        {plan.unknown.length > 0 && (
          <li className="flex items-start gap-1.5 text-amber-300">
            <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {t('csv.unknown_columns', { list: plan.unknown.join(', ') })}
          </li>
        )}
        {plan.readonly.length > 0 && (
          <li className="flex items-start gap-1.5 text-ink-3">
            <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {t('csv.readonly_columns', { list: plan.readonly.join(', ') })}
          </li>
        )}
      </ul>

      <div className="mt-4 rounded-lg border border-line bg-panel-2/60 p-3">
        <ImportOptions mode={plan.mode} empty={plan.empty} onChange={onOption} compact />
      </div>

      <div className="mt-4 flex flex-wrap gap-1" role="tablist" aria-label={t('csv.filter_label')}>
        {['all', ...CSV_ROW_ACTIONS].map((a) => {
          const n = a === 'all' ? c.total : c[a];
          return (
            <button
              key={a}
              role="tab"
              aria-selected={filter === a}
              disabled={!n}
              onClick={() => {
                setFilter(a);
                setLimit(PAGE);
              }}
              className={cx('cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium disabled:cursor-default disabled:opacity-40', filter === a ? 'bg-chrome text-forge' : 'text-ink-2 hover:bg-steel')}
            >
              {t(`csv.action_${a}`)} · {n}
            </button>
          );
        })}
      </div>

      <div className="mt-2 overflow-x-auto rounded-lg border border-line">
        <table className="w-full text-left text-xs">
          <thead className="bg-panel-2 text-ink-4">
            <tr>
              <th className="px-3 py-1.5 font-medium">{t('csv.th_line')}</th>
              <th className="px-3 py-1.5 font-medium">{t('csv.th_action')}</th>
              <th className="px-3 py-1.5 font-medium">{t('csv.th_record')}</th>
              <th className="px-3 py-1.5 font-medium">{t('csv.th_detail')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {shown.slice(0, limit).map((r) => (
              <tr key={r.line} className="align-top">
                <td className="px-3 py-1.5 font-mono tabular-nums text-ink-3">{r.line}</td>
                <td className="px-3 py-1.5">
                  <span className={cx('rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide', ACTION_TONE[r.action])}>{t(`csv.action_${r.action}`)}</span>
                </td>
                <td className="max-w-56 truncate px-3 py-1.5 text-ink-2" title={r.label}>
                  {r.label || '—'}
                </td>
                <td className="px-3 py-1.5">
                  {r.errors.length > 0 ? (
                    <ul className="space-y-0.5 text-rose-300">
                      {r.errors.map((e, i) => (
                        <li key={i}>{errText(e)}</li>
                      ))}
                    </ul>
                  ) : r.reason ? (
                    <span className="text-amber-300">{t(`csv.skip_${r.reason}`)}</span>
                  ) : r.changes.length ? (
                    <span className="font-mono text-[11px] text-ink-3">{r.changes.join(', ')}</span>
                  ) : (
                    <span className="text-ink-4">{t('csv.no_changes')}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length > limit && (
        <div className="mt-2 flex justify-center">
          <Button size="sm" variant="ghost" onClick={() => setLimit((l) => l + PAGE)}>
            {t('csv.show_more', { n: shown.length - limit })}
          </Button>
        </div>
      )}
    </Dialog>
  );
}
