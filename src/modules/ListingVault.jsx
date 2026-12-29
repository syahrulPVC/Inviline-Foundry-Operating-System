import { useMemo, useState } from 'react';
import { FileText, Tags, Store, X, Save, RotateCcw, PackageCheck, ListChecks, Link2, Lightbulb, LibraryBig } from 'lucide-react';
import storage from '../services/storageService.js';
import { useEntity } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { useToast } from '../components/Toaster.jsx';
import { OpenLink } from '../components/catalog/cells.jsx';
import { PageHeader, Card, Empty, StageBadge, Button, CHANNEL_STATUS_META, cx } from '../components/ui.jsx';
import { CopyButton, ProgressBar, FontPicker, BundleStateBadge, ASSET_STATUS_META } from '../components/release/shared.jsx';
import {
  LISTING_TEXT_FIELDS,
  LISTING_LIMITS,
  ASSET_KINDS,
  ASSET_STATUS,
  TAG_LIMIT,
  readListing,
  listingProgress,
  saveListingCopy,
  setAssetStatus,
  assetStatus,
  channelReady,
  checklistProgress,
} from '../services/releaseKitService.js';

export const FOCUS_PREF = 'release_focus_font';

/** Font aktif: dari rute, lalu font terakhir yang dibuka di board rilis, lalu font pertama. */
export function useFocusFont(fontId, fonts) {
  const sorted = useMemo(() => [...fonts].sort((a, b) => a.tracking_code.localeCompare(b.tracking_code)), [fonts]);
  const pref = storage.getPref(FOCUS_PREF, null);
  const font = sorted.find((f) => f.id === fontId) ?? sorted.find((f) => f.id === pref) ?? sorted[0] ?? null;
  return { sorted, font };
}

export function rememberFocus(id) {
  if (id && storage.getPref(FOCUS_PREF, null) !== id) storage.setPref(FOCUS_PREF, id);
}

export default function ListingVault({ fontId, navigate }) {
  const { t } = useI18n();
  const fonts = useEntity('fonts');
  const kits = useEntity('marketing_kits');
  const { sorted, font } = useFocusFont(fontId, fonts);
  const kit = font ? (kits.find((k) => k.font_id === font.id) ?? null) : null;

  const pick = (id) => {
    rememberFocus(id);
    navigate('listing', id);
  };

  return (
    <div>
      <PageHeader
        index={9}
        title={t('sidebar.item_listing')}
        subtitle={t('listing.subtitle')}
        actions={font && <FontPicker fonts={sorted} value={font.id} onChange={pick} label={t('release.pick_font')} />}
      />
      <div className="space-y-6 p-8">
        {!font ? (
          <Empty
            icon={FileText}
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
          <VaultEditor key={font.id} font={font} kit={kit} navigate={navigate} />
        )}
      </div>
    </div>
  );
}

const toDraft = (l) => ({
  ...Object.fromEntries(LISTING_TEXT_FIELDS.map((k) => [k, l[k] ?? ''])),
  bulletsText: l.bullets.join('\n'),
  tags: [...l.tags],
});

function VaultEditor({ font, kit, navigate }) {
  const { t, fmtDateTime } = useI18n();
  const toast = useToast();
  const stored = readListing(kit);
  const [draft, setDraft] = useState(null);
  const form = draft ?? toDraft(stored);
  const dirty = draft !== null;
  const set = (k, v) => setDraft({ ...form, [k]: v });
  const bullets = form.bulletsText.split('\n').map((b) => b.trim()).filter(Boolean);

  // Progres dihitung dari isi form (termasuk perubahan yang belum disimpan) agar umpan balik langsung.
  const progress = listingProgress({ ...stored, ...form, bullets }, font.channels ?? []);
  const bundle = checklistProgress(font);

  function save() {
    saveListingCopy(font.id, { ...form, bullets });
    setDraft(null);
    toast(t('listing.saved', { name: font.name }), 'success');
  }

  const bulletText = bullets.map((b) => `• ${b}`).join('\n');
  const tagText = form.tags.join(', ');
  const allText = [
    form.display_title && `# ${form.display_title}`,
    form.tagline,
    form.short_desc,
    form.long_desc,
    bullets.length ? `${t('listing.field_bullets')}:\n${bulletText}` : '',
    form.pairing && `${t('listing.field_pairing')}:\n${form.pairing}`,
    form.tags.length ? `${t('listing.field_tags')}: ${tagText}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return (
    <>
      {/* ---- Ringkasan font & sinkron produksi */}
      <div className="metal-panel flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-line bg-panel px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
          <span className="rounded bg-forge px-2 py-0.5 font-mono text-xs font-semibold text-lime-400 ring-1 ring-line-strong">{font.tracking_code}</span>
          <span className="min-w-0 truncate font-display text-lg font-semibold">{font.name}</span>
          <StageBadge status={font.stage_status} />
        </div>
        <div className="w-44 min-w-0">
          <div className="mb-1 flex items-center justify-between text-[11px] text-ink-3">
            <span>{t('listing.progress')}</span>
            <span className="font-mono tabular-nums text-ink-2">{progress.pct}%</span>
          </div>
          <ProgressBar pct={progress.pct} label={t('listing.progress')} />
        </div>
        <button
          onClick={() => navigate('bundle', font.id)}
          title={t('listing.open_bundle')}
          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-ink-2 ring-1 ring-line transition-colors duration-180 hover:bg-panel-2 hover:text-ink hover:ring-line-strong"
        >
          <PackageCheck className="size-4 text-lime-400" aria-hidden="true" />
          <span className="font-mono tabular-nums">
            {bundle.done}/{bundle.total}
          </span>
          <BundleStateBadge state={bundle.state} />
        </button>
      </div>

      {/* ---- Bar simpan */}
      <div
        className={cx(
          'sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-xs backdrop-blur transition-colors duration-180',
          dirty ? 'border-amber-500/40 bg-amber-500/10 text-amber-100' : 'border-line bg-panel/80 text-ink-3',
        )}
      >
        <span className="min-w-0 flex-1 truncate">
          {dirty ? t('listing.unsaved') : stored.updated_at ? t('listing.last_saved', { when: fmtDateTime(stored.updated_at) }) : t('listing.never_saved')}
        </span>
        <CopyButton text={allText} label={t('listing.copy_all')} />
        <Button size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={!dirty}>
          <RotateCcw className="size-3.5" aria-hidden="true" /> {t('common.discard')}
        </Button>
        <Button size="sm" variant="accent" onClick={save} disabled={!dirty}>
          <Save className="size-3.5" aria-hidden="true" /> {t('common.save')}
        </Button>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* ---- Master copy */}
        <Card title={t('listing.copy_title')} icon={FileText} actions={<span className="font-mono text-[11px] text-ink-4 tabular-nums">{progress.copy.done}/{progress.copy.total}</span>}>
          <div className="space-y-4">
            <Field id="display_title" label={t('listing.field_display_title')} hint={t('listing.hint_display_title')} value={form.display_title} limit={LISTING_LIMITS.display_title} copy={form.display_title}>
              <input id="lv-display_title" value={form.display_title} onChange={(e) => set('display_title', e.target.value)} placeholder={t('listing.ph_display_title', { name: font.name })} className={inputCls} />
            </Field>
            <Field id="tagline" label={t('listing.field_tagline')} value={form.tagline} limit={LISTING_LIMITS.tagline} copy={form.tagline}>
              <input id="lv-tagline" value={form.tagline} onChange={(e) => set('tagline', e.target.value)} placeholder={t('listing.ph_tagline')} className={inputCls} />
            </Field>
            <Field id="short_desc" label={t('listing.field_short_desc')} value={form.short_desc} limit={LISTING_LIMITS.short_desc} copy={form.short_desc}>
              <textarea id="lv-short_desc" rows={3} value={form.short_desc} onChange={(e) => set('short_desc', e.target.value)} placeholder={t('listing.ph_short_desc')} className={inputCls} />
            </Field>
            <Field id="long_desc" label={t('listing.field_long_desc')} value={form.long_desc} copy={form.long_desc}>
              <textarea id="lv-long_desc" rows={7} value={form.long_desc} onChange={(e) => set('long_desc', e.target.value)} placeholder={t('listing.ph_long_desc')} className={inputCls} />
            </Field>
            <Field id="bullets" label={t('listing.field_bullets')} hint={t('listing.hint_bullets', { n: bullets.length })} copy={bulletText}>
              <textarea id="lv-bullets" rows={5} value={form.bulletsText} onChange={(e) => set('bulletsText', e.target.value)} placeholder={t('listing.ph_bullets')} className={cx(inputCls, 'font-mono text-[12.5px]')} />
            </Field>
            <Field id="pairing" label={t('listing.field_pairing')} hint={t('listing.hint_pairing')} value={form.pairing} copy={form.pairing}>
              <textarea id="lv-pairing" rows={3} value={form.pairing} onChange={(e) => set('pairing', e.target.value)} placeholder={t('listing.ph_pairing')} className={inputCls} />
            </Field>
          </div>
        </Card>

        <div className="min-w-0 space-y-6">
          <TagPool tags={form.tags} onChange={(tags) => set('tags', tags)} moodTags={font.mood_tags ?? []} />
          <ChannelAssets font={font} listing={stored} progress={progress} navigate={navigate} />
          <Card title={t('listing.tips_title')} icon={Lightbulb}>
            <ul className="space-y-1.5 text-xs text-ink-3">
              {['tip_reuse', 'tip_status', 'tip_sync'].map((k) => (
                <li key={k} className="flex gap-2">
                  <span className="mt-1.5 size-1 shrink-0 rounded-full bg-violet-400" aria-hidden="true" />
                  {t(`listing.${k}`)}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

const inputCls =
  'w-full min-w-0 rounded-lg border border-line-strong bg-field px-3 py-2 text-sm text-ink placeholder:text-ink-4 transition-colors duration-180 hover:border-line-bright focus:border-line-bright focus:outline-none';

function Field({ id, label, hint, value, limit, copy, children }) {
  const { t } = useI18n();
  const len = value != null ? value.length : null;
  const over = limit && len > limit;
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor={`lv-${id}`} className="min-w-0 truncate text-[11px] font-semibold tracking-wider text-ink-3 uppercase">
          {label}
        </label>
        <span className="flex shrink-0 items-center gap-1">
          {limit ? (
            <span className={cx('font-mono text-[10.5px] tabular-nums', over ? 'text-rose-300' : 'text-ink-4')} title={over ? t('listing.over_limit', { n: limit }) : undefined}>
              {len}/{limit}
            </span>
          ) : len != null ? (
            <span className="font-mono text-[10.5px] text-ink-4 tabular-nums">{t('listing.chars', { n: len })}</span>
          ) : null}
          <CopyButton text={copy} />
        </span>
      </div>
      {children}
      {hint && <p className="mt-1 text-[11px] text-ink-4">{hint}</p>}
    </div>
  );
}

function TagPool({ tags, onChange, moodTags }) {
  const { t } = useI18n();
  const [input, setInput] = useState('');
  const full = tags.length >= TAG_LIMIT;
  const add = (raw) => {
    const incoming = raw
      .split(/[,\n;]/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (!incoming.length) return;
    const lower = new Set(tags.map((x) => x.toLowerCase()));
    const next = [...tags];
    for (const tag of incoming) if (!lower.has(tag.toLowerCase()) && next.length < TAG_LIMIT) (next.push(tag), lower.add(tag.toLowerCase()));
    onChange(next);
    setInput('');
  };
  const suggestions = moodTags.filter((m) => !tags.some((x) => x.toLowerCase() === m.toLowerCase()));
  return (
    <Card
      title={t('listing.field_tags')}
      icon={Tags}
      actions={
        <span className="flex items-center gap-1">
          <span className="font-mono text-[11px] text-ink-4 tabular-nums">
            {tags.length}/{TAG_LIMIT}
          </span>
          <CopyButton text={tags.join(', ')} />
        </span>
      }
    >
      <div className="flex flex-wrap gap-1.5">
        {tags.map((tag) => (
          <span key={tag} className="inline-flex max-w-full items-center gap-1 rounded-md bg-steel py-0.5 pr-0.5 pl-2 text-xs text-ink-2 ring-1 ring-line-strong">
            <span className="min-w-0 truncate">{tag}</span>
            <button
              type="button"
              onClick={() => onChange(tags.filter((x) => x !== tag))}
              aria-label={t('listing.tag_remove', { tag })}
              title={t('listing.tag_remove', { tag })}
              className="cursor-pointer rounded p-0.5 text-ink-4 transition-colors duration-180 hover:bg-steel-3 hover:text-ink"
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
        {!tags.length && <p className="text-xs text-ink-4">{t('listing.tags_empty')}</p>}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text');
            if (/[,\n;]/.test(text)) {
              e.preventDefault();
              add(input + text);
            }
          }}
          disabled={full}
          placeholder={full ? t('listing.tags_full') : t('listing.ph_tags')}
          aria-label={t('listing.ph_tags')}
          className={cx(inputCls, 'h-8 py-1 text-xs')}
        />
        <Button size="sm" type="submit" disabled={full || !input.trim()}>
          {t('common.add')}
        </Button>
      </form>
      {suggestions.length > 0 && !full && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line-soft pt-3">
          <span className="text-[11px] text-ink-4">{t('listing.tags_from_mood')}</span>
          {suggestions.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => add(m)}
              className="cursor-pointer rounded-md border border-dashed border-line-strong px-1.5 py-0.5 text-[11px] text-ink-3 transition-colors duration-180 hover:border-violet-400/60 hover:text-ink"
            >
              + {m}
            </button>
          ))}
        </div>
      )}
      <p className="mt-3 text-[11px] text-ink-4">{t('listing.tags_hint')}</p>
    </Card>
  );
}

function ChannelAssets({ font, listing, progress, navigate }) {
  const { t } = useI18n();
  const channels = font.channels ?? [];
  return (
    <Card
      title={t('listing.assets_title')}
      icon={Store}
      actions={<span className="font-mono text-[11px] text-ink-4 tabular-nums">{progress.assets.done}/{progress.assets.total}</span>}
      bodyClassName="p-0"
    >
      {!channels.length ? (
        <p className="p-4 text-xs text-ink-4">{t('listing.no_channels')}</p>
      ) : (
        <ul className="divide-y divide-line-soft">
          {channels.map((c) => {
            const paused = c.status === 'PAUSED';
            const ready = channelReady(listing, c.id);
            return (
              <li key={c.id} className={cx('px-4 py-3', paused && 'opacity-80')}>
                <div className="mb-2 flex items-center gap-2">
                  <span className={cx('size-1.5 shrink-0 rounded-full', ready ? 'bg-emerald-400' : 'bg-steel-4')} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-sm text-ink">{c.name || '—'}</span>
                  <OpenLink url={c.url} label={c.name} />
                  {ready && <span className="text-[10.5px] font-semibold text-emerald-300">{t('listing.channel_ready')}</span>}
                  <span className={cx('rounded-full px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap', CHANNEL_STATUS_META[c.status])}>{t(`channel_status.${c.status}`)}</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {ASSET_KINDS.map((kind) => {
                    const s = assetStatus(listing, c.id, kind);
                    return (
                      <label key={kind} className="min-w-0">
                        <span className="mb-0.5 block truncate text-[10.5px] text-ink-4">{t(`listing.asset_${kind}`)}</span>
                        <select
                          value={s}
                          onChange={(e) => setAssetStatus(font.id, c.id, kind, e.target.value)}
                          aria-label={`${c.name} · ${t(`listing.asset_${kind}`)}`}
                          className={cx('w-full min-w-0 cursor-pointer truncate rounded-md px-1.5 py-1 text-[11px] font-medium ring-1 ring-inset transition-colors duration-180', ASSET_STATUS_META[s])}
                        >
                          {ASSET_STATUS.map((st) => (
                            <option key={st} value={st}>
                              {t(`listing.asset_status_${st}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line-soft px-4 py-2.5">
        <button onClick={() => navigate('catalog', font.id, 'schedule')} className="flex cursor-pointer items-center gap-1 text-xs text-ink-3 transition-colors duration-180 hover:text-ink">
          <Link2 className="size-3.5" aria-hidden="true" /> {t('listing.edit_channels')}
        </button>
        <button onClick={() => navigate('marketing', font.id)} className="flex cursor-pointer items-center gap-1 text-xs text-ink-3 transition-colors duration-180 hover:text-ink">
          <ListChecks className="size-3.5" aria-hidden="true" /> {t('listing.open_facts')}
        </button>
      </div>
      <p className="border-t border-line-soft px-4 py-2 text-[11px] text-ink-4">{t('listing.assets_hint')}</p>
    </Card>
  );
}
