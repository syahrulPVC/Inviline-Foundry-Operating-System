import { useEffect, useSyncExternalStore } from 'react';
import { Fingerprint, RefreshCw, Loader2, Database, Info } from 'lucide-react';
import { Card, Button, Stat, Empty, cx, fmtBytes } from '../ui.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { buildCatalogIndex, cacheStats, getIndex, subscribeIndex } from '../../services/fontWatchdog.js';
import { SourceBadge } from './shared.jsx';

const em = (v) => (v == null ? '—' : v.toFixed(3));

export function useWatchdogIndex() {
  return useSyncExternalStore(subscribeIndex, getIndex);
}

export default function IndexPanel({ active }) {
  const { t, fmtDateTime } = useI18n();
  const index = useWatchdogIndex();
  const building = index.status === 'BUILDING';

  // Bangun indeks saat panel pertama dibuka (atau saat katalog berubah).
  useEffect(() => {
    if (!active) return;
    if (index.status === 'IDLE' || (index.status === 'READY' && index.stale)) buildCatalogIndex();
  }, [active, index.status, index.stale]);

  const entries = index.entries ?? [];
  const withFile = entries.filter((e) => e.source === 'FILE').length;
  const cache = cacheStats();

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label={t('watchdog.idx_entries')} value={entries.length} hint={t('watchdog.idx_entries_hint')} />
        <Stat label={t('watchdog.idx_with_file')} value={withFile} tone="sky" hint={t('watchdog.idx_with_file_hint')} />
        <Stat label={t('watchdog.idx_proxy')} value={entries.length - withFile} tone="amber" hint={t('watchdog.idx_proxy_hint')} />
        <Stat label={t('watchdog.idx_cache')} value={cache.entries} hint={fmtBytes(cache.bytes)} />
      </div>

      <Card
        title={t('watchdog.idx_title')}
        icon={Fingerprint}
        actions={
          <Button size="sm" onClick={() => buildCatalogIndex({ force: true })} disabled={building}>
            {building ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            {building ? t('watchdog.idx_building', { n: index.progress, total: index.total }) : t('watchdog.idx_rebuild')}
          </Button>
        }
        bodyClassName="p-0"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line-soft px-4 py-2.5 text-xs text-ink-3">
          <span className="flex items-center gap-1.5">
            <Info className="size-3.5 shrink-0 text-ink-4" aria-hidden="true" />
            {t('watchdog.idx_explain')}
          </span>
          {index.builtAt && <span className="font-mono text-[11px] text-ink-4">{t('watchdog.idx_built_at', { at: fmtDateTime(index.builtAt) })}</span>}
          {index.stale && !building && <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-200">{t('watchdog.idx_stale')}</span>}
        </div>
        {building && (
          <div className="h-1 bg-forge" role="progressbar" aria-valuemin={0} aria-valuemax={index.total} aria-valuenow={index.progress}>
            <div className="h-full bg-lime-400 transition-[width] duration-200" style={{ width: `${index.total ? (index.progress / index.total) * 100 : 0}%` }} />
          </div>
        )}
        {!entries.length ? (
          <div className="p-4">
            <Empty icon={Database} title={building ? t('watchdog.idx_building_short') : t('watchdog.idx_empty')} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-panel-2 text-[10px] uppercase tracking-wider text-ink-4">
                <tr>
                  <th className="px-4 py-2 font-medium">{t('watchdog.col_font')}</th>
                  <th className="px-3 py-2 font-medium">{t('watchdog.col_source')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('watchdog.col_glyphs')}</th>
                  <th className="px-3 py-2 text-right font-medium" title={t('watchdog.col_xh_hint')}>x/em</th>
                  <th className="px-3 py-2 text-right font-medium" title={t('watchdog.col_cap_hint')}>cap/em</th>
                  <th className="hidden px-3 py-2 text-right font-medium xl:table-cell" title={t('watchdog.col_ratio_hint')}>x/cap</th>
                  <th className="hidden px-3 py-2 text-right font-medium xl:table-cell" title={t('watchdog.col_width_hint')}>{t('watchdog.col_width')}</th>
                  <th className="px-4 py-2 font-medium">{t('watchdog.col_preview')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {entries.map((e) => (
                  <tr key={e.id} className="hover:bg-panel-2/60">
                    <td className="max-w-[16rem] px-4 py-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-forge px-1.5 py-0.5 font-mono text-[10px] font-semibold text-lime-400 ring-1 ring-line-strong">{e.tracking_code}</span>
                        <span className="truncate font-medium text-ink">{e.name}</span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-ink-4">
                        {e.style_name ?? '—'} · {e.category}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      <SourceBadge source={e.source} />
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-2">{e.fp.glyphs}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-2">{em(e.fp.metrics.x_height)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-2">{em(e.fp.metrics.cap_height)}</td>
                    <td className="hidden px-3 py-2 text-right font-mono tabular-nums text-ink-2 xl:table-cell">{em(e.fp.metrics.xh_cap)}</td>
                    <td className="hidden px-3 py-2 text-right font-mono tabular-nums text-ink-2 xl:table-cell">{em(e.fp.metrics.width_lower)}</td>
                    <td className="px-4 py-2">
                      <span className={cx('block max-w-[11rem] truncate text-lg leading-tight text-ink', e.source !== 'FILE' && 'opacity-60')} style={{ fontFamily: e.cssFont }}>
                        Aa Gg Rr 09
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
