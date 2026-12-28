import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useEntity } from '../../hooks/useStore.js';
import { useI18n } from '../../i18n/index.jsx';
import { aggregate, COLUMN_ROLES, DATE_ORDERS, guessOptions, KIND_METRICS, kindsOf } from '../../services/marketCsv.js';
import { applyMarketImport, channelOptions, formatMoney, IMPORT_MODES, MARKET_ENTITY, planMarketImport, readMapping, rememberMapping } from '../../services/marketService.js';
import Dialog, { Field, inputCls } from '../Dialog.jsx';
import { useToast } from '../Toaster.jsx';
import { BADGE, Button, cx } from '../ui.jsx';

const MONEY_KEYS = ['revenue', 'gross', 'taxes'];
const NUMBER_KEYS = Object.values(KIND_METRICS).flat().filter((k) => !MONEY_KEYS.includes(k));
const note = 'flex items-start gap-2 rounded-lg bg-field px-3 py-2 text-xs text-ink-2 ring-1 ring-line-strong';

/** Pratinjau satu file CSV: jenis data, kanal, arti kolom, dan pasangan font — semua bisa dikoreksi. */
export default function ImportDialog({ file, step, onDone, onClose }) {
  const { t, locale, fmtMonth } = useI18n();
  const toast = useToast();
  const fonts = useEntity('fonts');
  const metrics = useEntity(MARKET_ENTITY);
  const saved = useMemo(() => readMapping(file), [file]);
  const [channel, setChannel] = useState(file.channel ?? saved?.channel ?? '');
  const [month, setMonth] = useState(file.month ?? '');
  const [opts, setOpts] = useState(() => (saved ? { ...guessOptions(file, saved.columns), countRows: saved.countRows } : { columns: file.columns, order: file.order, ambiguous: file.ambiguous, countRows: file.countRows }));
  const [links, setLinks] = useState({});
  const [mode, setMode] = useState('replace');
  const { columns, order, ambiguous, countRows } = opts;

  const kinds = kindsOf(columns, countRows);
  const data = useMemo(() => aggregate(file, { columns, order, month: month || null, countRows }), [file, columns, order, month, countRows]);
  const plan = useMemo(() => planMarketImport(data.groups, { channel, hash: file.hash, links }, { fonts, metrics }), [data, channel, file.hash, links, fonts, metrics]);
  const sample = (i) => file.rows.find((r) => r[i])?.[i] ?? '—';
  const roleOf = (i) => COLUMN_ROLES.find((r) => columns[r] === i) ?? '';
  const setRole = (i, role) => {
    const next = Object.fromEntries(Object.entries(columns).filter(([r, at]) => at !== i && r !== role));
    if (role) next[role] = i;
    setOpts({ ...guessOptions(file, next) });
  };
  const monthLabel = (m) => fmtMonth(new Date(`${m}-01T00:00:00`));
  const unlinked = plan.products.filter((p) => !p.font).length;
  const skipped = Object.entries(data.skipped).filter(([, n]) => n > 0);
  const missing = !channel ? 'need_channel' : !kinds.length ? 'need_kind' : columns.date == null && !month ? 'need_month' : !plan.items.length ? 'need_rows' : null;

  const save = () => {
    applyMarketImport(plan, { channel, hash: file.hash, file: file.file_name, mode });
    rememberMapping(file.signature, { columns, countRows, channel });
    toast(t('mkt.saved', { file: file.file_name }), 'success');
    onDone();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title={step ? t('mkt.dialog_title_n', { file: file.file_name, step }) : t('mkt.dialog_title', { file: file.file_name })}
      footer={
        <>
          {missing && <p className="mr-auto text-xs text-ink-2">{t(`mkt.${missing}`)}</p>}
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!!missing} onClick={save}>{t('mkt.save')}</Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
          {t('mkt.detected')}
          {kinds.map((k) => <span key={k} className={cx('rounded px-2 py-0.5 text-xs', BADGE.solid)}>{t(`mkt.kind_${k}`)}</span>)}
          {!kinds.length && <span className={cx('rounded px-2 py-0.5 text-xs', BADGE.frame)}>{t('mkt.kind_unknown')}</span>}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('mkt.channel')}>
            <select value={channel} onChange={(e) => setChannel(e.target.value)} className={inputCls}>
              <option value="">{t('mkt.pick')}</option>
              {channelOptions(fonts).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </select>
          </Field>
          {columns.date == null && (
            <Field label={t('mkt.month')} hint={t('mkt.month_hint')}>
              <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls} />
            </Field>
          )}
          {ambiguous && (
            <Field label={t('mkt.date_order')} hint={t('mkt.date_order_hint')}>
              <select value={order} onChange={(e) => setOpts((o) => ({ ...o, order: e.target.value }))} className={inputCls}>
                {DATE_ORDERS.map((o) => <option key={o} value={o}>{t(`mkt.order_${o}`)}</option>)}
              </select>
            </Field>
          )}
        </div>

        <section>
          <h3 className="text-xs font-medium text-ink-2">{t('mkt.columns')}</h3>
          <p className="mt-0.5 mb-2 text-xs text-ink-3">{t('mkt.columns_hint')}</p>
          <div className="max-h-56 overflow-auto rounded-lg ring-1 ring-line">
            <table className="w-full table-fixed text-left sm:table-auto text-xs">
              <thead className="sticky top-0 bg-panel-solid text-ink-3">
                <tr>
                  <th className="px-3 py-1.5 font-medium">{t('mkt.col_header')}</th>
                  <th className="hidden px-3 py-1.5 font-medium sm:table-cell">{t('mkt.col_sample')}</th>
                  <th className="px-3 py-1.5 font-medium">{t('mkt.col_role')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {file.headers.map((h, i) => (
                  <tr key={i}>
                    <td className="max-w-48 px-3 py-1.5 font-medium text-ink">
                      <span className="block truncate">{h || '—'}</span>
                      <span className="block truncate font-normal text-ink-3 sm:hidden">{sample(i)}</span>
                    </td>
                    <td className="hidden max-w-56 truncate px-3 py-1.5 text-ink-3 sm:table-cell">{sample(i)}</td>
                    <td className="px-3 py-1.5">
                      <select aria-label={`${t('mkt.col_role')} · ${h}`} value={roleOf(i)} onChange={(e) => setRole(i, e.target.value)} className={cx(inputCls, 'overflow-hidden text-ellipsis whitespace-nowrap')}>
                        <option value="">{t('mkt.role_none')}</option>
                        {COLUMN_ROLES.map((r) => <option key={r} value={r}>{t(`mkt.role_${r}`)}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {columns.product == null && <p role="status" className="mt-2 text-xs font-medium text-ink">{t('mkt.no_product')}</p>}
          {columns.sales == null && (
            <label className="mt-2 flex items-center gap-2 text-xs text-ink-2">
              <input type="checkbox" checked={countRows} onChange={(e) => setOpts((o) => ({ ...o, countRows: e.target.checked }))} />
              {t('mkt.count_rows')}
            </label>
          )}
        </section>

        {plan.items.length > 0 && (
          <section>
            <h3 className="mb-2 text-xs font-medium text-ink-2">{t('mkt.result')}</h3>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-4">
              <Item label={t('mkt.period')} value={plan.months.length > 1 ? `${monthLabel(plan.months[0])} – ${monthLabel(plan.months.at(-1))}` : monthLabel(plan.months[0])} />
              {Object.entries(plan.revenue).map(([c, v]) => <Item key={c} label={t('mkt.m_revenue')} value={formatMoney(v, c, locale)} />)}
              {Object.keys(plan.revenue).length === 1 && ['gross', 'taxes'].filter((k) => plan.totals[k]).map((k) => <Item key={k} label={t(`mkt.m_${k}`)} value={formatMoney(plan.totals[k], Object.keys(plan.revenue)[0], locale)} />)}
              {NUMBER_KEYS.filter((k) => plan.totals[k]).map((k) => <Item key={k} label={t(`mkt.m_${k}`)} value={plan.totals[k].toLocaleString(locale)} />)}
            </dl>
            {skipped.length > 0 && <p className="mt-2 text-xs text-ink-3">{t('mkt.skipped')} {skipped.map(([k, n]) => t(`mkt.skip_${k}`, { n })).join(', ')}.</p>}
          </section>
        )}

        {plan.repeated && <p className={note}><AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {t('mkt.repeated')}</p>}
        {plan.conflicts > 0 && (
          <fieldset className="rounded-lg px-3 py-2.5 ring-1 ring-line-strong">
            <legend className="px-1 text-xs font-medium text-ink">{t('mkt.conflict', { n: plan.conflicts })}</legend>
            {IMPORT_MODES.map((m) => (
              <label key={m} className="flex items-start gap-2 py-0.5 text-xs text-ink-2">
                <input type="radio" name="mkt-mode" className="mt-0.5" checked={mode === m} onChange={() => setMode(m)} /> {t(`mkt.mode_${m}`)}
              </label>
            ))}
          </fieldset>
        )}

        {plan.products.length > 0 && (
          <details open={unlinked > 0 && unlinked <= 8}>
            <summary className="cursor-pointer text-xs font-medium text-ink-2">{t('mkt.products', { n: plan.products.length - unlinked, total: plan.products.length })}</summary>
            <p className="mt-1 mb-2 text-xs text-ink-3">{t('mkt.products_hint')}</p>
            <ul className="max-h-56 divide-y divide-line-soft overflow-y-auto rounded-lg ring-1 ring-line">
              {[...plan.products].sort((a, b) => !!a.font - !!b.font).slice(0, 300).map((p) => (
                <li key={p.key} className="grid items-center gap-2 px-3 py-1.5 text-xs sm:grid-cols-[1fr_220px]">
                  <span className="truncate text-ink" title={p.product}>{p.product}</span>
                  <FontSelect fonts={fonts} label={p.product} value={p.font?.id ?? ''} onChange={(id) => setLinks((l) => ({ ...l, [p.key]: id }))} />
                </li>
              ))}
            </ul>
          </details>
        )}
        <p className="text-xs text-ink-3">{t('mkt.privacy')}</p>
      </div>
    </Dialog>
  );
}

function Item({ label, value }) {
  return (
    <div>
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className="font-semibold text-ink tabular-nums">{value}</dd>
    </div>
  );
}

export function FontSelect({ fonts, label, value, onChange }) {
  const { t } = useI18n();
  return (
    <select aria-label={t('mkt.link_label', { product: label })} value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      <option value="">{t('mkt.no_font')}</option>
      {[...fonts].sort((a, b) => a.name.localeCompare(b.name)).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
    </select>
  );
}
