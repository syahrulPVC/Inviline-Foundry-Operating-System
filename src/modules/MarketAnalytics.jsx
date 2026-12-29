import { useMemo, useRef, useState } from 'react';
import { ArrowRight, BarChart3, FileUp, History, Link2, ScrollText, Store, Trash2, Type } from 'lucide-react';
import Dialog, { inputCls } from '../components/Dialog.jsx';
import ImportDialog, { FontSelect } from '../components/market/ImportDialog.jsx';
import { nameOf } from '../components/market/MarketSummaryCard.jsx';
import MonthChart from '../components/market/MonthChart.jsx';
import { useToast } from '../components/Toaster.jsx';
import { BADGE, Button, Card, cx, Empty, PageHeader, Stat } from '../components/ui.jsx';
import { useEntity } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { analyzeCsv, decodeCsv, MARKET_FILE_LIMIT, MarketCsvError } from '../services/marketCsv.js';
import { analyzeMarket, channelName, currenciesOf, formatMoney, linkProduct, listImports, MARKET_ENTITY, monthRange, removeImport, resolveFonts } from '../services/marketService.js';

const PERIODS = [1, 3, 6, 12, 0];
const FONT_LIMIT = 25;

/** Analitik kanal: unggah CSV marketplace apa pun → penjualan & traffic per kanal, bulan, dan font. */
export default function MarketAnalytics({ navigate }) {
  const { t, tError, locale, fmtDateTime, fmtMonth } = useI18n();
  const toast = useToast();
  const input = useRef(null);
  const fonts = useEntity('fonts');
  const stored = useEntity(MARKET_ENTITY);
  const metrics = useMemo(() => resolveFonts(stored, fonts), [stored, fonts]);
  const [queue, setQueue] = useState({ files: [], total: 0 });
  const [drag, setDrag] = useState(false);
  const [channel, setChannel] = useState('');
  const [months, setMonths] = useState(12);
  const [range, setRange] = useState(null);
  const [currency, setCurrency] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [allFonts, setAllFonts] = useState(false);

  const channels = useMemo(() => [...new Set(metrics.map((r) => r.marketplace))].sort(), [metrics]);
  const active = channels.includes(channel) ? channel : '';
  const currencies = useMemo(() => currenciesOf(metrics.filter((r) => !active || r.marketplace === active)), [metrics, active]);
  const cur = currencies.includes(currency) ? currency : null;
  const data = useMemo(() => analyzeMarket(metrics, { channel: active, months, range, currency: cur }), [metrics, active, months, range, cur]);
  // Pilihan bulan: dari data paling awal sampai paling akhir di semua kanal.
  const allMonths = useMemo(() => {
    const own = metrics.map((r) => r.month).filter(Boolean).sort();
    return own.length ? monthRange(own[0], own.at(-1)).reverse() : [];
  }, [metrics]);
  const noData = data ? (active ? [active] : channels).filter((c) => !data.byChannel.some((x) => x.key === c)) : [];
  const imports = useMemo(() => listImports(metrics), [metrics]);

  const n = (v) => (v ? v.toLocaleString(locale) : '—');
  const pct = (v) => (v == null ? '—' : `${(v * 100).toLocaleString(locale, { maximumFractionDigits: 1 })}%`);
  const money = (v) => (v ? formatMoney(v, data.currency, locale) : '—');
  const month = (m) => fmtMonth(new Date(`${m}-01T00:00:00`));
  const change = (k) => {
    const prev = data.previous?.[k];
    if (!prev || !data.byChannel.length) return undefined;
    const d = Math.round(((data.totals[k] - prev) / prev) * 100);
    return t('mkt.change', { d: `${d > 0 ? '+' : ''}${d}%` });
  };

  const readFiles = async (list) => {
    const ok = [];
    for (const f of list) {
      try {
        if (f.size > MARKET_FILE_LIMIT) throw new MarketCsvError('MARKET_TOO_LARGE', { max: `${MARKET_FILE_LIMIT / 1024 / 1024} MB` });
        ok.push(analyzeCsv(decodeCsv(await f.arrayBuffer()), f.name));
      } catch (err) {
        toast(`${f.name}: ${tError(err)}`, 'error');
      }
    }
    if (ok.length) setQueue({ files: ok, total: ok.length });
  };
  const next = () => setQueue((q) => ({ ...q, files: q.files.slice(1) }));
  const pick = () => input.current?.click();
  const file = queue.files[0];

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); readFiles([...e.dataTransfer.files]); }}
    >
      <PageHeader index={13} title={t('nav.analytics')} subtitle={t('mkt.subtitle')} actions={<Button variant="primary" onClick={pick}><FileUp className="size-4" aria-hidden="true" /> {t('mkt.upload')}</Button>} />
      <input ref={input} type="file" multiple accept=".csv,.tsv,.txt,text/csv" className="hidden" data-market-input onChange={(e) => { readFiles([...e.target.files]); e.target.value = ''; }} />
      <div className={cx('space-y-6 p-4 sm:p-8', drag && 'bg-steel/40')}>
        {!data ? (
          <Empty icon={BarChart3} title={t('mkt.empty_title')} action={<Button variant="primary" onClick={pick}><FileUp className="size-4" aria-hidden="true" /> {t('mkt.upload')}</Button>}>{t('mkt.empty_hint')}</Empty>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label={t('mkt.channel')} value={active} onChange={(e) => setChannel(e.target.value)} className={cx(inputCls, 'w-auto!')}>
                <option value="">{t('mkt.all_channels')}</option>
                {channels.map((c) => <option key={c} value={c}>{channelName(c)}</option>)}
              </select>
              <select aria-label={t('mkt.period')} value={range ? 'custom' : months} onChange={(e) => (e.target.value === 'custom' ? setRange({ from: data.from, to: data.to }) : (setRange(null), setMonths(Number(e.target.value))))} className={cx(inputCls, 'w-auto!')}>
                {PERIODS.map((p) => <option key={p} value={p}>{p === 1 ? t('mkt.last_month') : p ? t('mkt.last_months', { n: p }) : t('mkt.all_time')}</option>)}
                <option value="custom">{t('mkt.custom_range')}</option>
              </select>
              {range && ['from', 'to'].map((k) => (
                <select
                  key={k}
                  aria-label={t(`mkt.range_${k}`)}
                  value={range[k]}
                  onChange={(e) => {
                    const m = e.target.value;
                    // Bulan awal tidak boleh melewati bulan akhir: ujung satunya ikut bergeser.
                    setRange(k === 'from' ? { from: m, to: m > range.to ? m : range.to } : { from: m < range.from ? m : range.from, to: m });
                  }}
                  className={cx(inputCls, 'w-auto!')}
                >
                  {[...new Set([...allMonths, range[k]])].map((m) => <option key={m} value={m}>{t(`mkt.range_${k}`)} {month(m)}</option>)}
                </select>
              ))}
              {currencies.length > 1 && (
                <select aria-label={t('mkt.role_currency')} value={data.currency} onChange={(e) => setCurrency(e.target.value)} className={cx(inputCls, 'w-auto!')}>
                  {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              )}
              <p className="text-xs text-ink-3">{[
                !range && (data.from === data.to ? month(data.to) : `${month(data.from)} – ${month(data.to)}`),
                noData.length > 0 && t('mkt.no_data_in_period', { names: noData.map(channelName).join(', ') }),
                currencies.length > 1 && t('mkt.currency_note', { currency: data.currency }),
              ].filter(Boolean).join('. ')}</p>
            </div>

            <div className="grid grid-cols-2 gap-4 max-lg:[&>:last-child]:col-span-2 lg:grid-cols-5">
              <Stat label={t('mkt.m_revenue')} value={money(data.totals.revenue)} hint={change('revenue')} />
              <Stat label={t('mkt.m_sales')} value={n(data.totals.sales)} hint={change('sales')} />
              <Stat label={t('mkt.m_average')} value={money(data.totals.average)} />
              <Stat label={t('mkt.m_views')} value={n(data.totals.views)} hint={change('views')} />
              <Stat label={t('mkt.m_conversion')} value={pct(data.totals.conversion)} hint={t('mkt.conversion_hint')} />
            </div>

            <Card title={t('mkt.by_month')} icon={BarChart3}><MonthChart rows={data.byMonth} currency={data.currency} /></Card>

            <Card title={t('mkt.by_channel')} icon={Store} bodyClassName="p-0">
              <Table head={[t('mkt.channel'), t('mkt.m_revenue'), t('mkt.m_sales'), t('mkt.m_average'), t('mkt.m_views'), t('mkt.m_conversion'), t('mkt.m_gross'), t('mkt.m_taxes'), t('mkt.m_downloads'), t('mkt.m_refunds')]}>
                {data.byChannel.map((c) => (
                  <Row key={c.key} cells={[money(c.revenue), n(c.sales), money(c.average), n(c.views), pct(c.conversion), money(c.gross), money(c.taxes), n(c.downloads), n(c.refunds)]}>
                    <button type="button" className="cursor-pointer font-medium text-ink hover:underline" onClick={() => setChannel(c.key)}>{channelName(c.key)}</button>
                  </Row>
                ))}
              </Table>
            </Card>

            {data.byLicense.length > 0 && (
              <Card title={t('mkt.by_license')} icon={ScrollText} bodyClassName="p-0">
                <Table head={[t('mkt.role_license'), t('mkt.m_sales'), t('mkt.m_revenue'), t('mkt.m_average')]}>
                  {data.byLicense.map((l) => <Row key={l.name} cells={[n(l.sales), money(l.revenue), money(l.average)]}>{l.name || t('mkt.no_license')}</Row>)}
                </Table>
              </Card>
            )}

            <Card title={t('mkt.by_font')} icon={Type} bodyClassName="p-0">
              {data.byFont.length ? (
                <>
                  <Table head={[t('mkt.font'), t('mkt.m_revenue'), t('mkt.m_sales'), t('mkt.m_views'), t('mkt.m_conversion'), t('mkt.m_downloads'), t('mkt.evaluation')]}>
                    {data.byFont.slice(0, allFonts ? undefined : FONT_LIMIT).map((f) => (
                      <Row
                        key={f.id}
                        cells={[money(f.revenue), n(f.sales), n(f.views), pct(f.conversion), n(f.downloads),
                          f.verdict ? (
                            <button key="v" type="button" title={t(`mkt.verdict_${f.verdict}_hint`)} onClick={() => navigate('listing', f.id)} className={cx('inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px]', f.verdict === 'STRONG' ? BADGE.solid : BADGE.frame)}>
                              {t(`mkt.verdict_${f.verdict}`)} <ArrowRight className="size-3" aria-hidden="true" />
                            </button>
                          ) : '—']}
                      >
                        <button type="button" className="cursor-pointer font-medium text-ink hover:underline" onClick={() => navigate('catalog', f.id)}>{nameOf(fonts, f.id)}</button>
                      </Row>
                    ))}
                  </Table>
                  <div className="space-y-1 px-4 py-3 text-xs text-ink-3">
                    {[...new Set(data.byFont.map((f) => f.verdict).filter(Boolean))].map((v) => <p key={v}><span className="font-medium text-ink-2">{t(`mkt.verdict_${v}`)}:</span> {t(`mkt.verdict_${v}_hint`)}</p>)}
                    {!allFonts && data.byFont.length > FONT_LIMIT && <Button size="sm" onClick={() => setAllFonts(true)}>{t('mkt.show_all', { n: data.byFont.length })}</Button>}
                  </div>
                </>
              ) : <p className="px-4 py-3 text-[13px] text-ink-3">{t('mkt.none')}</p>}
            </Card>

            {data.unlinked.length > 0 && (
              <Card title={t('mkt.unlinked', { n: data.unlinked.length })} icon={Link2}>
                <p className="mb-3 text-[13px] text-ink-3">{t('mkt.unlinked_hint')}</p>
                <ul className="max-h-80 divide-y divide-line-soft overflow-y-auto">
                  {data.unlinked.slice(0, 100).map((p) => (
                    <li key={p.key} className="grid items-center gap-2 py-2 text-[13px] sm:grid-cols-[1fr_auto_220px]">
                      <span className="min-w-0 truncate text-ink" title={p.product}>{p.product}</span>
                      <span className="text-xs text-ink-3 tabular-nums">{p.revenue ? money(p.revenue) : p.sales ? t('mkt.n_sold', { n: n(p.sales) }) : p.views ? t('mkt.n_views', { n: n(p.views) }) : ''}</span>
                      <FontSelect fonts={fonts} label={p.product} value="" onChange={(id) => linkProduct(p.product, id)} />
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </>
        )}

        {imports.length > 0 && (
          <Card title={t('mkt.history')} icon={History}>
            <ul className="divide-y divide-line-soft">
              {imports.map((x) => (
                <li key={x.hash} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{x.file}</p>
                    <p className="text-xs text-ink-3">{channelName(x.channel)} · {x.kinds.map((k) => t(`mkt.kind_${k}`)).join(', ')} · {x.months.length > 1 ? `${month(x.months[0])} – ${month(x.months.at(-1))}` : month(x.months[0])} · {fmtDateTime(x.at)}</p>
                  </div>
                  <Button size="sm" variant="ghost" aria-label={t('mkt.remove_label', { file: x.file })} onClick={() => setRemoving(x)}><Trash2 className="size-3.5" aria-hidden="true" /></Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {file && <ImportDialog key={file.hash + queue.files.length} file={file} step={queue.total > 1 ? `${queue.total - queue.files.length + 1}/${queue.total}` : null} onDone={next} onClose={next} />}
      {removing && (
        <Dialog
          open
          size="sm"
          onClose={() => setRemoving(null)}
          title={t('mkt.remove_title')}
          footer={
            <>
              <Button variant="ghost" onClick={() => setRemoving(null)}>{t('common.cancel')}</Button>
              <Button variant="primary" onClick={() => { removeImport(removing.hash); setRemoving(null); }}>{t('mkt.remove')}</Button>
            </>
          }
        >
          <p className="text-[13px] text-ink-2">{t('mkt.remove_hint', { file: removing.file })}</p>
        </Dialog>
      )}
    </div>
  );
}

function Table({ head, children }) {
  return (
    <div className="overflow-x-auto">
      <table className={cx('w-full text-left text-[13px]', head.length > 4 ? 'min-w-[720px]' : 'min-w-[440px]')}>
        <thead className="text-xs text-ink-3">
          <tr>{head.map((h, i) => <th key={h} className={cx('px-4 py-2 font-medium whitespace-nowrap', i && 'text-right')}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line-soft">{children}</tbody>
      </table>
    </div>
  );
}

function Row({ children, cells }) {
  return (
    <tr>
      <th scope="row" className="max-w-56 truncate px-4 py-2 text-left font-normal">{children}</th>
      {cells.map((c, i) => <td key={i} className="px-4 py-2 text-right whitespace-nowrap text-ink-2 tabular-nums">{c}</td>)}
    </tr>
  );
}
