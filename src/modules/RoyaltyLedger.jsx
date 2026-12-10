import { useMemo, useRef, useState } from 'react';
import { Landmark, ReceiptText, Handshake, Plus, Pencil, Trash2, FileDown, FileUp, BarChart3, TriangleAlert, LibraryBig } from 'lucide-react';
import { useEntity } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { useToast } from '../components/Toaster.jsx';
import Dialog, { Field, inputCls } from '../components/Dialog.jsx';
import { PageHeader, Card, Empty, Stat, Button, cx } from '../components/ui.jsx';
import { ProgressBar } from '../components/release/shared.jsx';
import {
  CURRENCIES,
  ROYALTY_STATUS,
  LICENSE_TYPES,
  LICENSE_SCOPES,
  INVOICE_STATUS,
  HANDOVER_STATUS,
  VALIDITY,
  LEDGER_FILE_LIMIT,
  flattenLedger,
  primaryCurrency,
  ledgerMetrics,
  licenseValidity,
  saveRoyalty,
  saveLicense,
  removeRoyalty,
  removeLicense,
  setRoyaltyStatus,
  downloadLedger,
  planLedgerImport,
  applyLedgerImport,
  currentPeriod,
  todayIso,
} from '../services/ledgerService.js';
import { CHANNEL_PRESETS } from '../data/channelPresets.js';

const TABS = ['royalties', 'licenses'];

const ROYALTY_META = {
  PENDING: 'bg-steel text-ink-2 ring-line-strong',
  REPORTED: 'bg-sky-500/10 text-sky-200 ring-sky-500/30',
  PAID: 'bg-emerald-500/10 text-emerald-200 ring-emerald-500/30',
  DISPUTED: 'bg-rose-500/10 text-rose-200 ring-rose-500/30',
};
const VALIDITY_META = {
  ACTIVE: 'bg-emerald-500/10 text-emerald-200 ring-emerald-500/30',
  PERPETUAL: 'bg-sky-500/10 text-sky-200 ring-sky-500/30',
  EXPIRING: 'bg-amber-500/10 text-amber-200 ring-amber-500/30',
  EXPIRED: 'bg-rose-500/10 text-rose-200 ring-rose-500/30',
  UPCOMING: 'bg-violet-500/10 text-violet-200 ring-violet-500/30',
};
const INVOICE_META = {
  NOT_INVOICED: 'text-ink-3',
  INVOICED: 'text-sky-300',
  PAID: 'text-emerald-300',
  OVERDUE: 'text-rose-300',
};

const pill = 'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset';
const selectCls =
  'h-7 min-w-0 max-w-full cursor-pointer rounded-md border border-line-strong bg-field px-1.5 text-xs text-ink transition-colors duration-180 hover:border-line-bright focus:border-line-bright focus:outline-none';
const iconBtn = 'shrink-0 cursor-pointer rounded-md p-1 text-ink-4 transition-colors duration-180';

/** Format nominal sesuai locale UI; mata uang tidak dikonversi. */
export function useMoney() {
  const { locale } = useI18n();
  return useMemo(() => {
    const cache = new Map();
    return (amount, currency) => {
      if (!cache.has(currency)) {
        try {
          cache.set(currency, new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: currency === 'IDR' || currency === 'JPY' ? 0 : 2 }));
        } catch {
          cache.set(currency, null);
        }
      }
      const f = cache.get(currency);
      return f ? f.format(amount ?? 0) : `${currency} ${(amount ?? 0).toFixed(2)}`;
    };
  }, [locale]);
}

export default function RoyaltyLedger({ fontId, view, navigate }) {
  const { t, fmtMonth } = useI18n();
  const toast = useToast();
  const money = useMoney();
  const fonts = useEntity('fonts');
  const sortedFonts = useMemo(() => [...fonts].sort((a, b) => a.tracking_code.localeCompare(b.tracking_code)), [fonts]);
  const { royalties, licenses } = useMemo(() => flattenLedger(sortedFonts), [sortedFonts]);
  const tab = TABS.includes(view) ? view : 'royalties';
  const defaultCurrency = primaryCurrency(royalties, licenses);
  const [currencyPick, setCurrencyPick] = useState(null);
  const currencies = [...new Set([defaultCurrency, ...royalties.map((r) => r.currency), ...licenses.map((l) => l.currency)])];
  const currency = currencies.includes(currencyPick) ? currencyPick : defaultCurrency;
  const m = ledgerMetrics(royalties, licenses, currency);

  const [editRoyalty, setEditRoyalty] = useState(null); // null | {} (baru) | entri
  const [editLicense, setEditLicense] = useState(null);
  const [importPlan, setImportPlan] = useState(null);
  const fileRef = useRef(null);

  const setTab = (next) => navigate('ledger', fontId, next);
  const fontById = (id) => sortedFonts.find((f) => f.id === id);
  const periodLabel = (p) => fmtMonth(new Date(`${p}-01T00:00:00`));

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > LEDGER_FILE_LIMIT) throw Object.assign(new Error('too large'), { code: 'IMPORT_SIZE' });
      const plan = planLedgerImport(await file.text(), sortedFonts);
      if (!plan.royalties && !plan.licenses) throw Object.assign(new Error('empty'), { code: 'IMPORT_EMPTY' });
      setImportPlan({ ...plan, fileName: file.name });
    } catch (err) {
      toast(t(`ledger.err_${err.code ?? 'IMPORT_JSON'}`), 'error');
    }
  }

  function confirmImport() {
    applyLedgerImport(importPlan);
    toast(t('ledger.import_done', { royalties: importPlan.royalties, licenses: importPlan.licenses }), 'success');
    setImportPlan(null);
  }

  function exportNow() {
    const data = downloadLedger(sortedFonts);
    toast(t('ledger.export_done', { n: data.fonts.length }), 'success');
  }

  const maxOf = (rows) => Math.max(1, ...rows.map(([, v]) => v));

  return (
    <div>
      <PageHeader
        index={11}
        title={t('sidebar.item_ledger')}
        subtitle={t('ledger.subtitle')}
        actions={
          sortedFonts.length > 0 && (
            <>
              <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={onFile} />
              <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()} title={t('ledger.import_hint')}>
                <FileUp className="size-3.5" aria-hidden="true" /> {t('ledger.import')}
              </Button>
              <Button size="sm" onClick={exportNow} disabled={!royalties.length && !licenses.length} title={t('ledger.export_hint')}>
                <FileDown className="size-3.5" aria-hidden="true" /> {t('ledger.export')}
              </Button>
              <Button size="sm" variant="accent" onClick={() => (tab === 'licenses' ? setEditLicense({}) : setEditRoyalty({}))}>
                <Plus className="size-3.5" aria-hidden="true" /> {t(tab === 'licenses' ? 'ledger.add_license' : 'ledger.add_royalty')}
              </Button>
            </>
          )
        }
      />
      <div className="space-y-6 p-8">
        {!sortedFonts.length ? (
          <Empty
            icon={Landmark}
            title={t('release.no_fonts')}
            action={
              <Button size="sm" onClick={() => navigate('catalog')}>
                <LibraryBig className="size-3.5" aria-hidden="true" /> {t('empty.open_catalog')}
              </Button>
            }
          >
            {t('release.no_fonts_hint')}
          </Empty>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-ink-3">{t('ledger.currency_note')}</p>
              {currencies.length > 1 && (
                <label className="flex items-center gap-2 text-xs text-ink-3">
                  {t('ledger.summary_currency')}
                  <select value={currency} onChange={(e) => setCurrencyPick(e.target.value)} className={selectCls}>
                    {currencies.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              <Stat
                label={t('ledger.stat_royalty', { currency })}
                value={money(m.royaltyTotal, currency)}
                tone="emerald"
                hint={t('ledger.stat_royalty_hint', { paid: money(m.royaltyPaid, currency), outstanding: money(m.royaltyOutstanding, currency) })}
              />
              <Stat label={t('ledger.stat_license_fees', { currency })} value={money(m.licenseFees, currency)} tone="sky" hint={t('ledger.stat_license_fees_hint', { unpaid: money(m.licenseUnpaid, currency) })} />
              <Stat label={t('ledger.stat_active')} value={m.activeLicenses} tone="zinc" hint={t('ledger.stat_active_hint', { n: m.expiring })} />
              <Stat
                label={t('ledger.stat_action')}
                value={m.pendingReports + m.awaitingInvoice + m.awaitingHandover}
                tone="amber"
                hint={t('ledger.stat_action_hint', { reports: m.pendingReports, invoice: m.awaitingInvoice, handover: m.awaitingHandover })}
              />
            </div>
            {m.otherCurrencies.length > 0 && <p className="-mt-3 text-[11px] text-ink-4">{t('ledger.other_currencies', { list: m.otherCurrencies.join(', ') })}</p>}

            <Card title={t('ledger.breakdown_title', { currency })} icon={BarChart3}>
              {m.royaltyTotal > 0 ? (
                <div className="grid gap-6 lg:grid-cols-3">
                  {[
                    { id: 'channel', rows: m.byChannel, label: (k) => k },
                    { id: 'font', rows: m.byFont, label: (k) => (fontById(k) ? `${fontById(k).tracking_code} · ${fontById(k).name}` : k) },
                    { id: 'period', rows: m.byPeriod, label: periodLabel },
                  ].map((g) => (
                    <div key={g.id} className="min-w-0">
                      <p className="mb-2 text-[11px] font-semibold tracking-wider text-ink-4 uppercase">{t(`ledger.by_${g.id}`)}</p>
                      <ul className="space-y-2">
                        {g.rows.map(([k, v]) => (
                          <li key={k} className="min-w-0">
                            <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                              <span className="min-w-0 truncate text-ink-2" title={g.label(k)}>
                                {g.label(k)}
                              </span>
                              <span className="shrink-0 font-mono text-[11px] text-ink tabular-nums">{money(v, currency)}</span>
                            </div>
                            <ProgressBar pct={Math.round((v / maxOf(g.rows)) * 100)} tone={g.id === 'period' ? 'violet' : g.id === 'font' ? 'lime' : 'emerald'} label={g.label(k)} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-2 text-center text-xs text-ink-4">{t('ledger.breakdown_empty', { currency })}</p>
              )}
            </Card>

            <div className="flex flex-wrap gap-1 border-b border-line" role="tablist" aria-label={t('ledger.tabs')}>
              {TABS.map((id) => {
                const Icon = id === 'royalties' ? ReceiptText : Handshake;
                const n = id === 'royalties' ? royalties.length : licenses.length;
                return (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={tab === id}
                    onClick={() => setTab(id)}
                    className={cx(
                      '-mb-px flex cursor-pointer items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors duration-180',
                      tab === id ? 'border-lime-400 text-ink' : 'border-transparent text-ink-3 hover:text-ink',
                    )}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    {t(`ledger.tab_${id}`)}
                    <span className="font-mono text-[11px] text-ink-4 tabular-nums">{n}</span>
                  </button>
                );
              })}
            </div>

            {tab === 'royalties' ? (
              <RoyaltyTable key={fontId ?? 'all'} rows={royalties} fonts={sortedFonts} focusFontId={fontId} money={money} periodLabel={periodLabel} onEdit={setEditRoyalty} />
            ) : (
              <LicenseTable key={fontId ?? 'all'} rows={licenses} fonts={sortedFonts} focusFontId={fontId} money={money} onEdit={setEditLicense} />
            )}
          </>
        )}
      </div>

      {editRoyalty && <RoyaltyDialog entry={editRoyalty} fonts={sortedFonts} defaultFontId={fontId} defaultCurrency={currency} onClose={() => setEditRoyalty(null)} />}
      {editLicense && <LicenseDialog entry={editLicense} fonts={sortedFonts} defaultFontId={fontId} defaultCurrency={currency} onClose={() => setEditLicense(null)} />}
      {importPlan && (
        <Dialog
          open
          size="sm"
          title={t('ledger.import_title')}
          onClose={() => setImportPlan(null)}
          footer={
            <>
              <Button size="sm" variant="ghost" onClick={() => setImportPlan(null)}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" variant="accent" onClick={confirmImport}>
                <FileUp className="size-3.5" aria-hidden="true" /> {t('ledger.import_confirm')}
              </Button>
            </>
          }
        >
          <p className="font-mono text-xs break-all text-ink-3">{importPlan.fileName}</p>
          <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
            <li>{t('ledger.import_summary', { royalties: importPlan.royalties, licenses: importPlan.licenses, fonts: importPlan.fonts })}</li>
            {importPlan.skippedFonts > 0 && <li className="text-amber-300">{t('ledger.import_skipped_fonts', { n: importPlan.skippedFonts })}</li>}
            {importPlan.invalid > 0 && <li className="text-amber-300">{t('ledger.import_invalid', { n: importPlan.invalid })}</li>}
          </ul>
          <p className="mt-3 text-xs text-ink-4">{t('ledger.import_merge_note')}</p>
        </Dialog>
      )}
    </div>
  );
}

function FilterSelect({ value, onChange, label, children }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} title={label} className={cx(selectCls, 'max-w-[11rem]')}>
      {children}
    </select>
  );
}

function RoyaltyTable({ rows, fonts, focusFontId, money, periodLabel, onEdit }) {
  const { t } = useI18n();
  const toast = useToast();
  const [fontF, setFontF] = useState(focusFontId && fonts.some((f) => f.id === focusFontId) ? focusFontId : 'ALL');
  const [periodF, setPeriodF] = useState('ALL');
  const [channelF, setChannelF] = useState('ALL');
  const [statusF, setStatusF] = useState('ALL');
  const periods = [...new Set(rows.map((r) => r.period))].sort().reverse();
  const channels = [...new Set(rows.map((r) => r.channel))].sort();
  const shown = rows.filter(
    (r) => (fontF === 'ALL' || r.font_id === fontF) && (periodF === 'ALL' || r.period === periodF) && (channelF === 'ALL' || r.channel === channelF) && (statusF === 'ALL' || r.status === statusF),
  );

  function remove(r) {
    if (!window.confirm(t('ledger.confirm_delete_royalty', { channel: r.channel, period: periodLabel(r.period) }))) return;
    removeRoyalty(r.font_id, r.id);
    toast(t('ledger.deleted'), 'info');
  }

  return (
    <Card
      title={t('ledger.royalty_title')}
      icon={ReceiptText}
      bodyClassName="p-0"
    >
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line-soft px-4 py-2.5">
          <FilterSelect value={fontF} onChange={setFontF} label={t('ledger.filter_font')}>
            <option value="ALL">{t('ledger.all_fonts')}</option>
            {fonts.map((f) => (
              <option key={f.id} value={f.id}>
                {f.tracking_code} · {f.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect value={periodF} onChange={setPeriodF} label={t('ledger.filter_period')}>
            <option value="ALL">{t('ledger.all_periods')}</option>
            {periods.map((p) => (
              <option key={p} value={p}>
                {periodLabel(p)}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect value={channelF} onChange={setChannelF} label={t('ledger.filter_channel')}>
            <option value="ALL">{t('ledger.all_channels')}</option>
            {channels.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect value={statusF} onChange={setStatusF} label={t('ledger.filter_status')}>
            <option value="ALL">{t('ledger.all_status')}</option>
            {ROYALTY_STATUS.map((s) => (
              <option key={s} value={s}>
                {t(`ledger.rstatus_${s}`)}
              </option>
            ))}
          </FilterSelect>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead className="border-b border-line bg-panel-2 text-[10.5px] font-medium tracking-wider text-ink-3 uppercase">
            <tr>
              <th className="px-4 py-2 font-medium">{t('ledger.col_period')}</th>
              <th className="px-2 py-2 font-medium">{t('ledger.col_font')}</th>
              <th className="px-2 py-2 font-medium">{t('ledger.col_channel')}</th>
              <th className="px-2 py-2 text-right font-medium">{t('ledger.col_units')}</th>
              <th className="px-2 py-2 text-right font-medium">{t('ledger.col_amount')}</th>
              <th className="px-2 py-2 font-medium">{t('ledger.col_status')}</th>
              <th className="w-16 px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {shown.map((r) => (
              <tr key={r.id} className="align-top transition-colors duration-180 hover:bg-panel-2">
                <td className="px-4 py-2.5 whitespace-nowrap text-ink-2">{periodLabel(r.period)}</td>
                <td className="max-w-[12rem] px-2 py-2.5">
                  <span className="block truncate text-ink" title={r.font.name}>
                    <span className="font-mono text-[11px] text-lime-400">{r.font.tracking_code}</span> {r.font.name}
                  </span>
                  {r.note && (
                    <span className="mt-0.5 block truncate text-[11px] text-ink-4" title={r.note}>
                      {r.note}
                    </span>
                  )}
                </td>
                <td className="max-w-[9rem] truncate px-2 py-2.5 text-ink-2" title={r.channel}>
                  {r.channel}
                </td>
                <td className="px-2 py-2.5 text-right font-mono text-ink-3 tabular-nums">{r.units || '—'}</td>
                <td className="px-2 py-2.5 text-right font-mono whitespace-nowrap text-ink tabular-nums">{money(r.amount, r.currency)}</td>
                <td className="px-2 py-2.5">
                  <select
                    value={r.status}
                    onChange={(e) => setRoyaltyStatus(r.font_id, r.id, e.target.value)}
                    aria-label={t('ledger.col_status')}
                    className={cx('h-6 cursor-pointer rounded-full px-1.5 text-[11px] font-medium ring-1 ring-inset transition-colors duration-180 focus:outline-none', ROYALTY_META[r.status])}
                  >
                    {ROYALTY_STATUS.map((s) => (
                      <option key={s} value={s}>
                        {t(`ledger.rstatus_${s}`)}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-2 text-right whitespace-nowrap">
                  <button type="button" onClick={() => onEdit(r)} title={t('common.edit')} aria-label={t('common.edit')} className={cx(iconBtn, 'hover:bg-steel hover:text-ink')}>
                    <Pencil className="size-3.5" aria-hidden="true" />
                  </button>
                  <button type="button" onClick={() => remove(r)} title={t('common.delete')} aria-label={t('common.delete')} className={cx(iconBtn, 'hover:bg-rose-500/15 hover:text-rose-300')}>
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-xs text-ink-4">
                  {rows.length ? t('ledger.filter_empty') : t('ledger.royalty_empty')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function LicenseTable({ rows, fonts, focusFontId, money, onEdit }) {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const today = todayIso();
  const [fontF, setFontF] = useState(focusFontId && fonts.some((f) => f.id === focusFontId) ? focusFontId : 'ALL');
  const [validF, setValidF] = useState('ALL');
  const [invoiceF, setInvoiceF] = useState('ALL');
  const withValidity = rows.map((l) => ({ ...l, validity: licenseValidity(l, today) }));
  const shown = withValidity.filter(
    (l) => (fontF === 'ALL' || l.font_id === fontF) && (validF === 'ALL' || l.validity.state === validF) && (invoiceF === 'ALL' || l.invoice_status === invoiceF),
  );

  function remove(l) {
    if (!window.confirm(t('ledger.confirm_delete_license', { client: l.client }))) return;
    removeLicense(l.font_id, l.id);
    toast(t('ledger.deleted'), 'info');
  }

  return (
    <Card
      title={t('ledger.license_title')}
      icon={Handshake}
      bodyClassName="p-0"
    >
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line-soft px-4 py-2.5">
          <FilterSelect value={fontF} onChange={setFontF} label={t('ledger.filter_font')}>
            <option value="ALL">{t('ledger.all_fonts')}</option>
            {fonts.map((f) => (
              <option key={f.id} value={f.id}>
                {f.tracking_code} · {f.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect value={validF} onChange={setValidF} label={t('ledger.filter_validity')}>
            <option value="ALL">{t('ledger.all_validity')}</option>
            {VALIDITY.map((s) => (
              <option key={s} value={s}>
                {t(`ledger.valid_${s}`)}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect value={invoiceF} onChange={setInvoiceF} label={t('ledger.filter_invoice')}>
            <option value="ALL">{t('ledger.all_invoice')}</option>
            {INVOICE_STATUS.map((s) => (
              <option key={s} value={s}>
                {t(`ledger.invoice_${s}`)}
              </option>
            ))}
          </FilterSelect>
      </div>
      <ul className="divide-y divide-line-soft">
        {shown.map((l) => (
          <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 px-4 py-3 transition-colors duration-180 hover:bg-panel-2 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 truncate text-sm font-medium text-ink" title={l.client}>
                  {l.client}
                </span>
                <span className="rounded bg-steel px-1.5 py-px text-[10.5px] font-medium text-ink-2">{t(`ledger.ltype_${l.type}`)}</span>
              </p>
              <p className="mt-0.5 truncate text-[11.5px] text-ink-3">
                <span className="font-mono text-[11px] text-lime-400">{l.font.tracking_code}</span> {l.font.name}
                {l.contract_ref && <span className="text-ink-4"> · {l.contract_ref}</span>}
              </p>
              <p className="mt-1.5 flex flex-wrap gap-1">
                {l.scopes.length ? (
                  l.scopes.map((s) => (
                    <span key={s} className="rounded bg-forge px-1.5 py-px text-[10.5px] text-ink-2 ring-1 ring-line-soft">
                      {t(`ledger.scope_${s}`)}
                    </span>
                  ))
                ) : (
                  <span className="text-[11px] text-ink-4">{t('ledger.scope_none')}</span>
                )}
              </p>
              {l.note && (
                <p className="mt-1 line-clamp-2 text-[11px] break-words text-ink-4" title={l.note}>
                  {l.note}
                </p>
              )}
            </div>
            <div className="order-last col-span-2 min-w-0 space-y-1 text-[11.5px] md:order-none md:col-span-1">
              <p className="flex flex-wrap items-center gap-2">
                <span className={cx(pill, VALIDITY_META[l.validity.state])}>
                  {t(`ledger.valid_${l.validity.state}`)}
                  {l.validity.state === 'EXPIRING' && <span className="ml-1 font-mono opacity-80">D-{l.validity.days}</span>}
                </span>
                <span className="text-ink-4">
                  {fmtDate(l.start_date)} → {l.end_date ? fmtDate(l.end_date) : t('ledger.no_end')}
                </span>
              </p>
              <p className="flex flex-wrap gap-x-3 gap-y-0.5">
                <span className={INVOICE_META[l.invoice_status]}>
                  {t('ledger.invoice')}: {t(`ledger.invoice_${l.invoice_status}`)}
                </span>
                <span className={l.handover_status === 'DELIVERED' ? 'text-emerald-300' : 'text-amber-300'}>
                  {t('ledger.handover')}: {t(`ledger.handover_${l.handover_status}`)}
                </span>
              </p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <span className="font-mono text-sm whitespace-nowrap text-ink tabular-nums">{money(l.fee, l.currency)}</span>
              <span className="whitespace-nowrap">
                <button type="button" onClick={() => onEdit(l)} title={t('common.edit')} aria-label={t('common.edit')} className={cx(iconBtn, 'hover:bg-steel hover:text-ink')}>
                  <Pencil className="size-3.5" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => remove(l)} title={t('common.delete')} aria-label={t('common.delete')} className={cx(iconBtn, 'hover:bg-rose-500/15 hover:text-rose-300')}>
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </span>
            </div>
          </li>
        ))}
        {!shown.length && <li className="px-4 py-8 text-center text-xs text-ink-4">{rows.length ? t('ledger.filter_empty') : t('ledger.license_empty')}</li>}
      </ul>
    </Card>
  );
}

const fieldSelect = cx(inputCls, 'cursor-pointer transition-colors duration-180');

function initialFontId(entry, fonts, defaultFontId) {
  return entry.font_id ?? (fonts.some((f) => f.id === defaultFontId) ? defaultFontId : fonts[0]?.id);
}

function RoyaltyDialog({ entry, fonts, defaultFontId, defaultCurrency, onClose }) {
  const { t } = useI18n();
  const toast = useToast();
  const isNew = !entry.id;
  const [form, setForm] = useState(() => ({
    font_id: initialFontId(entry, fonts, defaultFontId),
    period: entry.period ?? currentPeriod(),
    channel: entry.channel ?? '',
    units: entry.units != null ? String(entry.units) : '',
    amount: entry.amount != null ? String(entry.amount) : '',
    currency: entry.currency ?? defaultCurrency,
    status: entry.status ?? 'PENDING',
    note: entry.note ?? '',
  }));
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const font = fonts.find((f) => f.id === form.font_id);
  const channelOptions = [...new Set([...(font?.channels ?? []).filter((c) => c.group === 'MARKETPLACE').map((c) => c.name), ...CHANNEL_PRESETS.filter((p) => p.group === 'MARKETPLACE').map((p) => p.name)])];

  function submit(e) {
    e.preventDefault();
    if (!form.channel.trim()) return setError(t('ledger.err_channel'));
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(form.period)) return setError(t('ledger.err_period'));
    try {
      saveRoyalty(form.font_id, { ...entry, ...form }, entry.font_id ?? null);
      toast(t(isNew ? 'ledger.royalty_added' : 'ledger.royalty_saved'), 'success');
      onClose();
    } catch (err) {
      setError(t(`ledger.err_${err.code ?? 'ROYALTY_INVALID'}`));
    }
  }

  return (
    <Dialog
      open
      title={t(isNew ? 'ledger.add_royalty' : 'ledger.edit_royalty')}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" variant="accent" type="submit" form="royalty-form">
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="royalty-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label={t('ledger.col_font')} className="sm:col-span-2">
          <select value={form.font_id} onChange={set('font_id')} className={fieldSelect}>
            {fonts.map((f) => (
              <option key={f.id} value={f.id}>
                {f.tracking_code} · {f.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('ledger.col_period')}>
          <input type="month" required value={form.period} onChange={set('period')} className={inputCls} />
        </Field>
        <Field label={t('ledger.col_channel')} hint={t('ledger.channel_hint')}>
          <input list="ledger-channels" required value={form.channel} onChange={set('channel')} maxLength={80} className={inputCls} />
          <datalist id="ledger-channels">
            {channelOptions.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label={t('ledger.col_units')}>
          <input type="number" min="0" step="1" inputMode="numeric" value={form.units} onChange={set('units')} className={inputCls} />
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
          <Field label={t('ledger.col_amount')}>
            <input type="number" min="0" step="0.01" inputMode="decimal" value={form.amount} onChange={set('amount')} className={inputCls} />
          </Field>
          <Field label={t('ledger.currency')}>
            <select value={form.currency} onChange={set('currency')} className={fieldSelect}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label={t('ledger.col_status')} className="sm:col-span-2">
          <select value={form.status} onChange={set('status')} className={fieldSelect}>
            {ROYALTY_STATUS.map((s) => (
              <option key={s} value={s}>
                {t(`ledger.rstatus_${s}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('ledger.note')} className="sm:col-span-2">
          <textarea rows={2} value={form.note} onChange={set('note')} maxLength={500} className={cx(inputCls, 'h-auto py-1.5')} placeholder={t('ledger.royalty_note_placeholder')} />
        </Field>
        {error && (
          <p className="flex items-center gap-1.5 text-xs text-rose-300 sm:col-span-2">
            <TriangleAlert className="size-3.5" aria-hidden="true" /> {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function LicenseDialog({ entry, fonts, defaultFontId, defaultCurrency, onClose }) {
  const { t } = useI18n();
  const toast = useToast();
  const isNew = !entry.id;
  const [form, setForm] = useState(() => ({
    font_id: initialFontId(entry, fonts, defaultFontId),
    client: entry.client ?? '',
    type: entry.type ?? 'EXTENDED',
    scopes: entry.scopes ?? [],
    fee: entry.fee != null ? String(entry.fee) : '',
    currency: entry.currency ?? defaultCurrency,
    start_date: entry.start_date ?? todayIso(),
    end_date: entry.end_date ?? '',
    invoice_status: entry.invoice_status ?? 'NOT_INVOICED',
    handover_status: entry.handover_status ?? 'PENDING',
    contract_ref: entry.contract_ref ?? '',
    note: entry.note ?? '',
  }));
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleScope = (s) => setForm((f) => ({ ...f, scopes: f.scopes.includes(s) ? f.scopes.filter((x) => x !== s) : [...f.scopes, s] }));

  function submit(e) {
    e.preventDefault();
    if (!form.client.trim()) return setError(t('ledger.err_client'));
    if (form.end_date && form.start_date && form.end_date < form.start_date) return setError(t('ledger.err_dates'));
    try {
      saveLicense(form.font_id, { ...entry, ...form, end_date: form.end_date || null }, entry.font_id ?? null);
      toast(t(isNew ? 'ledger.license_added' : 'ledger.license_saved'), 'success');
      onClose();
    } catch (err) {
      setError(t(`ledger.err_${err.code ?? 'LICENSE_INVALID'}`));
    }
  }

  return (
    <Dialog
      open
      size="lg"
      title={t(isNew ? 'ledger.add_license' : 'ledger.edit_license')}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" variant="accent" type="submit" form="license-form">
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="license-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label={t('ledger.client')}>
          <input required value={form.client} onChange={set('client')} maxLength={120} className={inputCls} placeholder={t('ledger.client_placeholder')} />
        </Field>
        <Field label={t('ledger.col_font')}>
          <select value={form.font_id} onChange={set('font_id')} className={fieldSelect}>
            {fonts.map((f) => (
              <option key={f.id} value={f.id}>
                {f.tracking_code} · {f.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('ledger.license_type')}>
          <select value={form.type} onChange={set('type')} className={fieldSelect}>
            {LICENSE_TYPES.map((s) => (
              <option key={s} value={s}>
                {t(`ledger.ltype_${s}`)}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
          <Field label={t('ledger.fee')}>
            <input type="number" min="0" step="0.01" inputMode="decimal" value={form.fee} onChange={set('fee')} className={inputCls} />
          </Field>
          <Field label={t('ledger.currency')}>
            <select value={form.currency} onChange={set('currency')} className={fieldSelect}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="text-xs font-medium text-ink-2">{t('ledger.scopes')}</legend>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {LICENSE_SCOPES.map((s) => {
              const on = form.scopes.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleScope(s)}
                  className={cx(
                    'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition-colors duration-180',
                    on ? 'bg-lime-400/15 text-lime-200 ring-lime-400/40' : 'bg-steel text-ink-3 ring-line-strong hover:text-ink',
                  )}
                >
                  {t(`ledger.scope_${s}`)}
                </button>
              );
            })}
          </div>
        </fieldset>
        <Field label={t('ledger.start_date')}>
          <input type="date" value={form.start_date} onChange={set('start_date')} className={inputCls} />
        </Field>
        <Field label={t('ledger.end_date')} hint={t('ledger.end_date_hint')}>
          <input type="date" value={form.end_date} min={form.start_date || undefined} onChange={set('end_date')} className={inputCls} />
        </Field>
        <Field label={t('ledger.invoice')}>
          <select value={form.invoice_status} onChange={set('invoice_status')} className={fieldSelect}>
            {INVOICE_STATUS.map((s) => (
              <option key={s} value={s}>
                {t(`ledger.invoice_${s}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('ledger.handover')}>
          <select value={form.handover_status} onChange={set('handover_status')} className={fieldSelect}>
            {HANDOVER_STATUS.map((s) => (
              <option key={s} value={s}>
                {t(`ledger.handover_${s}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('ledger.contract_ref')} className="sm:col-span-2">
          <input value={form.contract_ref} onChange={set('contract_ref')} maxLength={80} className={inputCls} placeholder={t('ledger.contract_placeholder')} />
        </Field>
        <Field label={t('ledger.contract_note')} className="sm:col-span-2">
          <textarea rows={3} value={form.note} onChange={set('note')} maxLength={1000} className={cx(inputCls, 'h-auto py-1.5')} placeholder={t('ledger.contract_note_placeholder')} />
        </Field>
        {error && (
          <p className="flex items-center gap-1.5 text-xs text-rose-300 sm:col-span-2">
            <TriangleAlert className="size-3.5" aria-hidden="true" /> {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
