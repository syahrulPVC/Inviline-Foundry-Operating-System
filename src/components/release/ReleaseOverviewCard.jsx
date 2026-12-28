import { useEffect, useMemo } from 'react';
import { ArrowRight, Pencil, ShieldCheck } from 'lucide-react';
import { useAsync } from '../../hooks/useAsync.js';
import { useAccess, useSession } from '../../hooks/useAuth.js';
import { useEntity, usePrefValue } from '../../hooks/useStore.js';
import { useI18n } from '../../i18n/index.jsx';
import { readReviews } from '../../services/cannibalService.js';
import { canManageRelease, GATE_GROUPS, readPolicy, readRules, releaseOverview } from '../../services/releaseGate.js';
import { TIERS } from '../../services/sketchDefs.js';
import { Card, cx } from '../ui.jsx';

/** Modul tempat tiap syarat dibereskan. */
const MODULE_OF = { qc: 'tracking', tier: 'coverage', cannibal: 'cannibal', bundle: 'bundle', listing: 'listing', pricing: 'guidelines' };
const HELD_LIMIT = 5;
const rowCls = 'flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-[13px] text-ink-2 transition-colors duration-180 hover:bg-steel hover:text-ink';

/** Dashboard: gerbang rilis, tier, dan harga seluruh katalog; setiap baris membuka modulnya. */
export default function ReleaseOverviewCard({ navigate }) {
  const { t } = useI18n();
  const { canReview } = useAccess();
  const manage = canManageRelease(useSession());
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const kits = useEntity('marketing_kits');
  const notes = useEntity('handover_notes');
  const policy = usePrefValue(readPolicy);
  const rules = usePrefValue(readRules);
  const reviews = usePrefValue(readReviews);
  const data = useMemo(() => releaseOverview({ fonts, releases, kits, notes, policy, rules, reviews }), [fonts, releases, kits, notes, policy, rules, reviews]);
  const { data: queue, reload } = useAsync(async () => (canReview ? (await import('../../services/submissionService.js')).listSubmissions() : null));
  // Peran foundry bisa baru terbaca setelah dashboard tampil.
  useEffect(() => {
    if (canReview) reload();
  }, [canReview, reload]);
  const waiting = (queue ?? []).filter((s) => s.status === 'pending_approval').length;
  const itemLabel = (id) => t(`gate.item_${id}`, { tier: t(`guidelines.tier_${policy.min_tier}`) });
  const count = (n) => <span className="shrink-0 font-mono text-ink tabular-nums">{n}</span>;

  return (
    <Card
      title={t('gate.overview_title')}
      icon={ShieldCheck}
      actions={
        <button type="button" onClick={() => navigate('readiness')} className="flex shrink-0 cursor-pointer items-center gap-1 text-xs text-ink-3 hover:text-ink">
          {t('gate.overview_all')} <ArrowRight className="size-3" aria-hidden="true" />
        </button>
      }
    >
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {GATE_GROUPS.map((k) => (
          <div key={k} className={cx('rounded-lg bg-field px-3 py-2.5 ring-1', k === 'held' && data.groups.held ? 'ring-line-bright' : 'ring-line')}>
            <dt className="text-xs text-ink-3">{t(`gate.group_${k}`)}</dt>
            <dd className="font-display text-2xl font-semibold text-ink tabular-nums">{data.groups[k]}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 grid gap-6 lg:grid-cols-3">
        <section className="min-w-0">
          <h4 className="px-2 text-xs font-medium text-ink-3">{t('gate.held_title')}</h4>
          <ul className="mt-1.5">
            {data.held.slice(0, HELD_LIMIT).map(({ font, failed }) => (
              <li key={font.id}>
                <button type="button" className={rowCls} onClick={() => navigate('catalog', font.id, 'schedule')}>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">{font.name}</span>
                    <span className="block text-[11px] text-ink-4">{t('gate.closed', { n: failed.length })}: {failed.map(itemLabel).join(', ')}</span>
                  </span>
                  <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {!data.held.length && <p className="px-2 text-[13px] text-ink-3">{t('gate.held_none')}</p>}
          {data.held.length > HELD_LIMIT && <p className="px-2 pt-1 text-[11px] text-ink-4">{t('gate.held_more', { n: data.held.length - HELD_LIMIT })}</p>}
        </section>
        <section className="min-w-0">
          <h4 className="px-2 text-xs font-medium text-ink-3">{t('gate.todo')}</h4>
          <ul className="mt-1.5">
            {Object.entries(data.missing).map(([id, n]) => (
              <li key={id}>
                <button type="button" className={rowCls} onClick={() => navigate(MODULE_OF[id])}>
                  <span>{itemLabel(id)}</span> {count(t('gate.count_fonts', { n }))}
                </button>
              </li>
            ))}
            {canReview && queue && (
              <li>
                <button type="button" className={rowCls} onClick={() => navigate('review', null, 'queue')}>
                  <span>{t('gate.submissions')}</span> {count(waiting)}
                </button>
              </li>
            )}
          </ul>
          <p className="px-2 pt-1 text-[11px] text-ink-4">{t('gate.todo_hint')}</p>
        </section>
        <section className="min-w-0">
          <h4 className="px-2 text-xs font-medium text-ink-3">{t('gate.tier_prices')}</h4>
          <ul className="mt-1.5">
            {TIERS.map((k) => (
              <li key={k}>
                <button type="button" className={rowCls} onClick={() => navigate('guidelines')}>
                  <span>{t(`guidelines.tier_${k}`)} <span className="font-mono text-ink">${policy.prices[k].desktop}</span></span> {count(t('gate.count_fonts', { n: data.tiers[k] }))}
                </button>
              </li>
            ))}
            {data.unrated > 0 && (
              <li>
                <button type="button" className={rowCls} onClick={() => navigate('coverage')}>
                  <span>{t('gate.unrated')}</span> {count(t('gate.count_fonts', { n: data.unrated }))}
                </button>
                <p className="px-2 text-[11px] text-ink-4">{t('gate.unrated_hint')}</p>
              </li>
            )}
          </ul>
          {manage && (
            <button type="button" onClick={() => navigate('guidelines')} className="mt-2 flex cursor-pointer items-center gap-1 px-2 text-xs text-ink-3 hover:text-ink">
              <Pencil className="size-3" aria-hidden="true" /> {t('gate.policy_edit')}
            </button>
          )}
        </section>
      </div>
    </Card>
  );
}
