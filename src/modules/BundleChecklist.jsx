import { useState } from 'react';
import { PackageCheck, ClipboardList, Rocket, FileText, MessagesSquare, CircleCheck, CircleAlert, Info, Undo2, StickyNote, LibraryBig } from 'lucide-react';
import { useEntity } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { useToast } from '../components/Toaster.jsx';
import FontMaterialsCard from '../components/catalog/FontMaterialsCard.jsx';
import { PageHeader, Card, Empty, StageBadge, Stat, Button, cx } from '../components/ui.jsx';
import { ProgressBar, FontPicker, BundleStateBadge } from '../components/release/shared.jsx';
import { useFocusFont, rememberFocus } from './ListingVault.jsx';
import { AssetFilesCard } from '../components/storage/StorageSync.jsx';
import { releaseFolder } from '../lib/foundryStorage.js';
import {
  CHECKLIST_GROUPS,
  BUNDLE_STATES,
  readChecklist,
  checklistProgress,
  toggleChecklistItem,
  setChecklistNote,
  setBundleReady,
  bundleSignals,
  readListing,
  listingProgress,
} from '../services/releaseKitService.js';

export default function BundleChecklist({ fontId, navigate }) {
  const { t } = useI18n();
  const fonts = useEntity('fonts');
  const kits = useEntity('marketing_kits');
  const releases = useEntity('font_releases_and_xray');
  const notes = useEntity('handover_notes');
  const { sorted, font } = useFocusFont(fontId, fonts);
  const [filter, setFilter] = useState('ALL');

  const pick = (id) => {
    rememberFocus(id);
    navigate('bundle', id);
  };

  const rows = sorted.map((f) => {
    const kit = kits.find((k) => k.font_id === f.id) ?? null;
    return { font: f, kit, bundle: checklistProgress(f), listing: listingProgress(readListing(kit), f.channels ?? []) };
  });
  const counts = Object.fromEntries(BUNDLE_STATES.map((s) => [s, rows.filter((r) => r.bundle.state === s).length]));
  const shown = filter === 'ALL' ? rows : rows.filter((r) => r.bundle.state === filter);
  const current = rows.find((r) => r.font.id === font?.id) ?? null;

  return (
    <div>
      <PageHeader
        index={8}
        title={t('sidebar.item_bundle')}
        subtitle={t('bundle.subtitle')}
        actions={font && <FontPicker fonts={sorted} value={font.id} onChange={pick} label={t('release.pick_font')} />}
      />
      <div className="space-y-6 p-8">
        {!font ? (
          <Empty
            icon={PackageCheck}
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
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              <Stat label={t('bundle.state_RELEASE_READY')} value={counts.RELEASE_READY} tone="emerald" hint={t('bundle.stat_ready_hint')} />
              <Stat label={t('bundle.state_COMPLETE')} value={counts.COMPLETE} tone="sky" hint={t('bundle.stat_complete_hint')} />
              <Stat label={t('bundle.state_IN_PROGRESS')} value={counts.IN_PROGRESS} tone="amber" hint={t('bundle.stat_progress_hint')} />
              <Stat label={t('bundle.state_NOT_STARTED')} value={counts.NOT_STARTED} hint={t('bundle.stat_idle_hint')} />
            </div>

            <Card
              title={t('bundle.summary_title')}
              icon={ClipboardList}
              bodyClassName="p-0"
              actions={
                <div className="flex flex-wrap justify-end gap-1" role="tablist" aria-label={t('bundle.filter')}>
                  {['ALL', ...BUNDLE_STATES].map((s) => (
                    <button
                      key={s}
                      role="tab"
                      aria-selected={filter === s}
                      onClick={() => setFilter(s)}
                      className={cx(
                        'cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors duration-180',
                        filter === s ? 'bg-steel-2 text-ink ring-1 ring-line-strong' : 'text-ink-3 hover:bg-panel-2 hover:text-ink',
                      )}
                    >
                      {s === 'ALL' ? t('common.all') : t(`bundle.state_${s}`)}
                    </button>
                  ))}
                </div>
              }
            >
              <div className="hidden grid-cols-[minmax(0,1fr)_8rem_6.5rem_7.5rem] gap-4 border-b border-line bg-panel-2 px-4 py-2 text-[10.5px] font-medium tracking-wider text-ink-3 uppercase md:grid">
                <span>{t('bundle.col_font')}</span>
                <span>{t('bundle.col_bundle')}</span>
                <span>{t('bundle.col_listing')}</span>
                <span>{t('bundle.col_state')}</span>
              </div>
              <ul className="max-h-[320px] divide-y divide-line-soft overflow-y-auto">
                {shown.map(({ font: f, bundle, listing }) => {
                  const active = f.id === font.id;
                  return (
                    <li key={f.id}>
                      <button
                        onClick={() => pick(f.id)}
                        aria-current={active ? 'true' : undefined}
                        className={cx(
                          'grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-2.5 text-left transition-colors duration-180 md:grid-cols-[minmax(0,1fr)_8rem_6.5rem_7.5rem]',
                          active ? 'bg-steel-2/70 shadow-[inset_2px_0_0_var(--color-lime-400)]' : 'hover:bg-panel-2',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 font-mono text-[11px] whitespace-nowrap text-lime-400">{f.tracking_code}</span>
                          <span className="min-w-0 truncate text-sm text-ink">{f.name}</span>
                          <StageBadge status={f.stage_status} className="shrink-0" />
                        </span>
                        <span className="order-last col-span-2 flex items-center gap-2 md:order-none md:col-span-1">
                          <ProgressBar pct={bundle.pct} label={t('bundle.col_bundle')} />
                          <span className="w-9 shrink-0 text-right font-mono text-[11px] text-ink-2 tabular-nums">
                            {bundle.done}/{bundle.total}
                          </span>
                        </span>
                        <span className="hidden items-center gap-2 md:flex">
                          <ProgressBar pct={listing.pct} tone="violet" label={t('bundle.col_listing')} />
                          <span className="w-9 shrink-0 text-right font-mono text-[11px] text-ink-3 tabular-nums">{listing.pct}%</span>
                        </span>
                        <span className="justify-self-end md:justify-self-start">
                          <BundleStateBadge state={bundle.state} />
                        </span>
                      </button>
                    </li>
                  );
                })}
                {!shown.length && <li className="px-4 py-6 text-center text-xs text-ink-4">{t('bundle.filter_empty')}</li>}
              </ul>
            </Card>

            {current && <BundleDetail key={font.id} row={current} releases={releases} notes={notes} navigate={navigate} />}
          </>
        )}
      </div>
    </div>
  );
}

const SIGNAL_META = {
  ok: { Icon: CircleCheck, cls: 'text-emerald-300' },
  warn: { Icon: CircleAlert, cls: 'text-amber-300' },
  info: { Icon: Info, cls: 'text-ink-3' },
};

function BundleDetail({ row, releases, notes, navigate }) {
  const { t, fmtDateTime } = useI18n();
  const toast = useToast();
  const { font, kit, bundle, listing } = row;
  const checklist = readChecklist(font);
  const signals = bundleSignals(font, { releases, kit, notes });
  const [note, setNote] = useState(checklist.note);
  const noteDirty = note !== checklist.note;
  const complete = bundle.done === bundle.total;

  function markReady(ready) {
    setBundleReady(font.id, ready);
    toast(t(ready ? 'bundle.marked_ready' : 'bundle.unmarked_ready', { name: font.name }), ready ? 'success' : 'info');
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Card
        title={t('bundle.checklist_title', { name: font.name })}
        icon={PackageCheck}
        actions={<span className="font-mono text-[11px] text-ink-4 tabular-nums">{bundle.done}/{bundle.total}</span>}
        bodyClassName="p-0"
      >
        {CHECKLIST_GROUPS.map((g) => {
          const doneInGroup = g.items.filter((k) => checklist.items[k]?.done).length;
          return (
            <section key={g.id} className="border-b border-line-soft last:border-b-0" aria-labelledby={`bg-${g.id}`}>
              <header className="flex items-center justify-between gap-2 bg-panel-2/60 px-4 py-2">
                <h4 id={`bg-${g.id}`} className="text-[11px] font-semibold tracking-wider text-ink-3 uppercase">
                  {t(`bundle.group_${g.id}`)}
                </h4>
                <span className={cx('font-mono text-[10.5px] tabular-nums', doneInGroup === g.items.length ? 'text-emerald-300' : 'text-ink-4')}>
                  {doneInGroup}/{g.items.length}
                </span>
              </header>
              <ul className="divide-y divide-line-soft">
                {g.items.map((key) => {
                  const entry = checklist.items[key];
                  const done = !!entry?.done;
                  const sig = signals[key];
                  const { Icon, cls } = SIGNAL_META[sig.tone];
                  return (
                    <li key={key}>
                      <label className="flex cursor-pointer items-start gap-3 px-4 py-3 transition-colors duration-180 hover:bg-panel-2">
                        <input
                          type="checkbox"
                          checked={done}
                          onChange={(e) => toggleChecklistItem(font.id, key, e.target.checked)}
                          className="mt-0.5 size-4 shrink-0 cursor-pointer accent-lime-400"
                        />
                        <span className="min-w-0 flex-1">
                          <span className={cx('block text-sm transition-colors duration-180', done ? 'text-ink-3 line-through decoration-ink-4' : 'text-ink')}>{t(`bundle.item_${key}`)}</span>
                          <span className="mt-0.5 block text-[11.5px] text-ink-4">{t(`bundle.item_${key}_hint`)}</span>
                          <span className={cx('mt-1.5 flex items-start gap-1.5 text-[11.5px]', cls)}>
                            <Icon className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                            <span className="min-w-0">
                              <span className="text-ink-4">{t('bundle.signal')}: </span>
                              {t(`bundle.sig_${sig.key}`, sig.params)}
                            </span>
                          </span>
                        </span>
                        {done && entry?.at && <span className="hidden shrink-0 font-mono text-[10px] text-ink-4 lg:block">{fmtDateTime(entry.at)}</span>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </Card>

      <div className="min-w-0 space-y-6">
        <Card title={t('bundle.status_title')} icon={Rocket}>
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="font-display text-3xl font-semibold tabular-nums">{bundle.pct}%</p>
              <p className="text-[11px] text-ink-4">{t('bundle.items_done', { done: bundle.done, total: bundle.total })}</p>
            </div>
            <BundleStateBadge state={bundle.state} />
          </div>
          <ProgressBar pct={bundle.pct} className="mt-3" label={t('bundle.status_title')} />
          <p className="mt-3 text-xs text-ink-3">
            {bundle.state === 'RELEASE_READY'
              ? t('bundle.ready_since', { when: fmtDateTime(checklist.ready_at) })
              : complete
                ? t('bundle.ready_cta_hint')
                : t('bundle.remaining', { n: bundle.total - bundle.done })}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {bundle.state === 'RELEASE_READY' ? (
              <Button variant="secondary" size="sm" onClick={() => markReady(false)}>
                <Undo2 className="size-3.5" aria-hidden="true" /> {t('bundle.unmark_ready')}
              </Button>
            ) : (
              <Button variant="accent" size="sm" disabled={!complete} onClick={() => markReady(true)} title={complete ? undefined : t('bundle.ready_disabled')}>
                <Rocket className="size-3.5" aria-hidden="true" /> {t('bundle.mark_ready')}
              </Button>
            )}
          </div>
        </Card>

        <Card title={t('bundle.sync_title')} icon={FileText}>
          <div className="mb-1 flex items-center justify-between text-[11px] text-ink-3">
            <span>{t('bundle.col_listing')}</span>
            <span className="font-mono tabular-nums text-ink-2">{listing.pct}%</span>
          </div>
          <ProgressBar pct={listing.pct} tone="violet" label={t('bundle.col_listing')} />
          <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-panel-2 px-3 py-2">
              <dt className="text-[11px] text-ink-4">{t('bundle.sync_copy')}</dt>
              <dd className="font-mono text-ink tabular-nums">
                {listing.copy.done}/{listing.copy.total}
              </dd>
            </div>
            <div className="rounded-lg bg-panel-2 px-3 py-2">
              <dt className="text-[11px] text-ink-4">{t('bundle.sync_assets')}</dt>
              <dd className="font-mono text-ink tabular-nums">
                {listing.assets.done}/{listing.assets.total}
              </dd>
            </div>
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => navigate('listing', font.id)}>
              <FileText className="size-3.5" aria-hidden="true" /> {t('bundle.open_listing')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => navigate('notes')}>
              <MessagesSquare className="size-3.5" aria-hidden="true" /> {t('bundle.open_notes')}
            </Button>
          </div>
        </Card>

        <FontMaterialsCard font={font} navigate={navigate} />

        <Card title={t('bundle.note_title')} icon={StickyNote}>
          <textarea
            rows={4}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('bundle.note_placeholder')}
            aria-label={t('bundle.note_title')}
            className="w-full min-w-0 rounded-lg border border-line-strong bg-field px-3 py-2 text-sm text-ink transition-colors duration-180 placeholder:text-ink-4 hover:border-line-bright focus:border-line-bright focus:outline-none"
          />
          <div className="mt-2 flex justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={!noteDirty} onClick={() => setNote(checklist.note)}>
              {t('common.discard')}
            </Button>
            <Button
              size="sm"
              variant="accent"
              disabled={!noteDirty}
              onClick={() => {
                setChecklistNote(font.id, note.trim());
                setNote(note.trim());
                toast(t('bundle.note_saved'), 'success');
              }}
            >
              {t('common.save')}
            </Button>
          </div>
        </Card>

        {/* File paket rilis & spesimen: Supabase Storage (releases/<fontId>/…) atau IndexedDB lokal. */}
        <AssetFilesCard folder={releaseFolder(font.id)} title={t('storage.files_title', { name: font.name })} />
      </div>
    </div>
  );
}
