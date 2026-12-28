import { useState } from 'react';
import { useI18n } from '../../i18n/index.jsx';
import { formatMoney } from '../../services/marketService.js';
import { cx } from '../ui.jsx';

export const CHART_METRICS = ['revenue', 'sales', 'views'];

/** Batang per bulan, satu ukuran sekali tampil (tanpa sumbu ganda). */
export default function MonthChart({ rows, currency }) {
  const { t, locale } = useI18n();
  const available = CHART_METRICS.filter((k) => rows.some((r) => r[k]));
  const [picked, setPicked] = useState(null);
  const [hover, setHover] = useState(null);
  const metric = available.includes(picked) ? picked : available[0];
  if (!metric) return <p className="text-[13px] text-ink-3">{t('mkt.no_chart')}</p>;
  const fmt = (v, k = metric) => (k === 'revenue' ? formatMoney(v, currency, locale) : (v ?? 0).toLocaleString(locale));
  const max = niceMax(Math.max(...rows.map((r) => r[metric])));
  const short = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString(locale, { month: 'short', year: '2-digit' });
  const every = Math.ceil(rows.length / 12);
  const at = hover != null ? rows[hover] : null;

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-1" role="radiogroup" aria-label={t('mkt.chart_metric')}>
        {available.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={k === metric} onClick={() => setPicked(k)} className={cx('cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium', k === metric ? 'bg-chrome text-forge' : 'text-ink-2 hover:bg-steel')}>
            {t(`mkt.m_${k}`)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <div className="flex h-44 flex-col justify-between text-right text-[11px] text-ink-4 tabular-nums" aria-hidden="true">
          {[max, max / 2, 0].map((v) => <span key={v} className="-my-2">{fmt(v)}</span>)}
        </div>
        <div className="relative h-44" onMouseLeave={() => setHover(null)}>
          {[0, 50, 100].map((p) => <span key={p} className="absolute inset-x-0 border-t border-line-soft" style={{ top: `${p}%` }} />)}
          <div className="absolute inset-0 flex">
            {rows.map((r, i) => (
              <button
                key={r.month}
                type="button"
                aria-label={`${short(r.month)}: ${fmt(r[metric])}`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className="flex h-full min-w-0 flex-1 items-end justify-center px-px focus-visible:outline-1 focus-visible:outline-line-bright"
              >
                <span className={cx('block w-full max-w-6 rounded-t', hover === i ? 'bg-chrome-hover' : 'bg-chrome/75')} style={{ height: `${(Math.max(0, r[metric]) / max) * 100}%` }} />
              </button>
            ))}
          </div>
          {at && (
            <div className={cx('pointer-events-none absolute top-0 z-10 rounded-md bg-panel-solid px-2.5 py-1.5 text-xs whitespace-nowrap ring-1 ring-line-strong', hover > rows.length / 2 ? '-translate-x-full' : '')} style={{ left: `${((hover + 0.5) / rows.length) * 100}%` }}>
              <p className="font-semibold text-ink">{fmt(at[metric])}</p>
              <p className="text-ink-3">{short(at.month)}</p>
            </div>
          )}
        </div>
        <span />
        <div className="mt-1.5 flex text-[11px] text-ink-4" aria-hidden="true">
          {rows.map((r, i) => <span key={r.month} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">{(rows.length - 1 - i) % every === 0 && <span className={rows.length > 5 && (rows.length - 1 - i) % (every * 3) ? 'hidden sm:inline' : undefined}>{short(r.month)}</span>}</span>)}
        </div>
      </div>
      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-ink-3 hover:text-ink">{t('mkt.as_table')}</summary>
        <table className="mt-2 w-full text-left tabular-nums">
          <thead className="text-ink-3">
            <tr><th className="py-1 font-medium">{t('mkt.month')}</th>{available.map((k) => <th key={k} className="py-1 text-right font-medium">{t(`mkt.m_${k}`)}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-line-soft text-ink-2">
            {[...rows].reverse().map((r) => <tr key={r.month}><td className="py-1">{short(r.month)}</td>{available.map((k) => <td key={k} className="py-1 text-right">{fmt(r[k], k)}</td>)}</tr>)}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 4, 6, 8, 10].find((s) => s * p >= v);
  return Math.max(step * p, 2);
}
