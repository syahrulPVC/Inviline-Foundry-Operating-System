import { useMemo } from 'react';
import { ArrowRight, BarChart3, FileUp } from 'lucide-react';
import { useEntity } from '../../hooks/useStore.js';
import { useI18n } from '../../i18n/index.jsx';
import { analyzeMarket, channelName, formatMoney, MARKET_ENTITY, resolveFonts } from '../../services/marketService.js';
import { Button, Card } from '../ui.jsx';

const linkCls = 'flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-[13px] text-ink-2 transition-colors duration-180 hover:bg-steel hover:text-ink';

/** Dashboard: ringkasan penjualan & traffic 12 bulan dari CSV kanal. */
export default function MarketSummaryCard({ navigate }) {
  const { t, locale } = useI18n();
  const fonts = useEntity('fonts');
  const metrics = useEntity(MARKET_ENTITY);
  const data = useMemo(() => analyzeMarket(resolveFonts(metrics, fonts)), [metrics, fonts]);
  const n = (v) => v.toLocaleString(locale);
  const money = (v) => formatMoney(v, data.currency, locale);

  return (
    <Card
      title={t('mkt.card_title')}
      icon={BarChart3}
      actions={
        <button type="button" onClick={() => navigate('analytics')} className="flex shrink-0 cursor-pointer items-center gap-1 text-xs text-ink-3 hover:text-ink">
          {t('nav.analytics')} <ArrowRight className="size-3" aria-hidden="true" />
        </button>
      }
    >
      {!data ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-prose text-[13px] text-ink-3">{t('mkt.card_empty')}</p>
          <Button size="sm" onClick={() => navigate('analytics')}><FileUp className="size-3.5" aria-hidden="true" /> {t('mkt.upload')}</Button>
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[['revenue', money(data.totals.revenue)], ['sales', n(data.totals.sales)], ['views', data.totals.views ? n(data.totals.views) : '—'], ['conversion', data.totals.conversion == null ? '—' : `${(data.totals.conversion * 100).toLocaleString(locale, { maximumFractionDigits: 1 })}%`]].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-field px-3 py-2.5 ring-1 ring-line">
                <dt className="text-xs text-ink-3">{t(`mkt.m_${k}`)}</dt>
                <dd className="font-display text-2xl font-semibold text-ink tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-5 grid gap-6 lg:grid-cols-3">
            <List title={t('mkt.by_channel')} rows={data.byChannel.slice(0, 5).map((c) => ({ key: c.key, name: channelName(c.key), value: c.revenue ? money(c.revenue) : t('mkt.n_views', { n: n(c.views) }), go: () => navigate('analytics') }))} />
            <List title={t('mkt.top_fonts')} rows={data.byFont.filter((f) => f.sales > 0).sort((x, y) => y.sales - x.sales).slice(0, 5).map((f) => ({ key: f.id, name: nameOf(fonts, f.id), value: t('mkt.n_sold', { n: n(f.sales) }), go: () => navigate('catalog', f.id) }))} />
            <List title={t('mkt.to_check')} rows={data.byFont.filter((f) => f.verdict && f.verdict !== 'STRONG').slice(0, 5).map((f) => ({ key: f.id, name: nameOf(fonts, f.id), value: t(`mkt.verdict_${f.verdict}`), go: () => navigate('listing', f.id) }))} />
          </div>
          <p className="mt-3 px-2 text-[11px] text-ink-4">{t('mkt.card_note')}</p>
        </>
      )}
    </Card>
  );
}

export const nameOf = (fonts, id) => fonts.find((f) => f.id === id)?.name ?? '—';

function List({ title, rows }) {
  const { t } = useI18n();
  return (
    <section className="min-w-0">
      <h4 className="px-2 text-xs font-medium text-ink-3">{title}</h4>
      <ul className="mt-1.5">
        {rows.map((r) => (
          <li key={r.key}>
            <button type="button" className={linkCls} onClick={r.go}>
              <span className="truncate">{r.name}</span> <span className="shrink-0 text-ink tabular-nums">{r.value}</span>
            </button>
          </li>
        ))}
        {!rows.length && <li className="px-2 py-1.5 text-[13px] text-ink-3">{t('mkt.none')}</li>}
      </ul>
    </section>
  );
}
