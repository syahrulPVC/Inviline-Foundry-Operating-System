import { memo, useEffect, useMemo, useState } from 'react';
import { ClipboardPaste, ExternalLink, FileType2, ImageOff, RotateCcw, Search, X } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { useEntity, usePrefValue } from '../hooks/useStore.js';
import { useSession } from '../hooks/useAuth.js';
import { STAGE_STATUS } from '../data/schema.js';
import { PRESET_CATEGORIES, categoryLabel, customCategories } from '../data/categories.js';
import { updateFont, updateSchedule } from '../services/catalogService.js';
import { canManageRelease, POLICY_PREF, RULES_PREF } from '../services/releaseGate.js';
import { inventoryFacts, isFilled, linkColumns, linkOf, PLAIN_COLUMNS, saveDesktopPrice, saveLink, undoBulk } from '../services/inventoryService.js';
import storage from '../services/storageService.js';
import CategorySelect from '../components/CategorySelect.jsx';
import PasteLinksDialog from '../components/catalog/PasteLinksDialog.jsx';
import { useToast } from '../components/Toaster.jsx';
import { Button, cx, Empty, PageHeader } from '../components/ui.jsx';

const ALL = 'ALL';
const readPricing = () => JSON.stringify([storage.getPref(POLICY_PREF, null), storage.getPref(RULES_PREF, null)]);
const cellCls = 'h-8 w-full rounded border border-transparent bg-transparent px-2 text-xs text-ink hover:border-line-strong focus:border-line-bright focus:bg-field focus:outline-none';
const selectCls = 'h-9 rounded-md border border-line-strong bg-field px-2 text-xs';
const thCls = 'sticky top-0 z-10 border-b border-line-strong bg-panel-solid px-2 py-2 align-bottom font-medium whitespace-nowrap';

/** Semua font dalam satu tabel yang bisa diisi langsung, dengan data yang sama seperti modul lain. */
export default function InventoryTable({ navigate }) {
  const { t } = useI18n();
  const toast = useToast();
  const session = useSession();
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const pricing = usePrefValue(readPricing);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState(ALL);
  const [stage, setStage] = useState(ALL);
  const [missing, setMissing] = useState(ALL);
  const [ids, setIds] = useState([]);
  const [paste, setPaste] = useState(null); // { col?, text? }
  const [undo, setUndo] = useState(null);

  // Kolom hanya dibuat ulang bila daftar kanal berubah, supaya baris lain tidak ikut dirender ulang.
  const found = linkColumns(fonts);
  const columnKey = found.map((c) => c.id).join('\n');
  const columns = useMemo(() => found, [columnKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const facts = useMemo(() => inventoryFacts(fonts, releases), [fonts, releases, pricing]); // eslint-disable-line react-hooks/exhaustive-deps
  const labelOf = (c) => (typeof c === 'string' ? t(`inv.col_${c}`) : c.kind === 'field' ? t(`inv.col_${c.id}`) : c.name);
  const checks = [...PLAIN_COLUMNS, ...columns];
  const idOf = (c) => (typeof c === 'string' ? c : c.id);
  const filled = new Map(checks.map((c) => [idOf(c), fonts.filter((f) => isFilled(f, c, facts.get(f.id))).length]));

  // Baris yang baru diisi tetap tampil sampai filter diubah, supaya bisa mengisi ke bawah tanpa baris menghilang.
  useEffect(() => {
    const term = q.trim().toLowerCase();
    const col = checks.find((c) => idOf(c) === missing);
    setIds(
      fonts
        .filter((f) => !term || [f.name, f.tracking_code, f.family_name].some((v) => String(v ?? '').toLowerCase().includes(term)))
        .filter((f) => category === ALL || f.category === category)
        .filter((f) => stage === ALL || f.stage_status === stage)
        .filter((f) => !col || !isFilled(f, col, facts.get(f.id)))
        .sort((a, b) => a.tracking_code.localeCompare(b.tracking_code))
        .map((f) => f.id),
    );
  }, [q, category, stage, missing, fonts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const byId = new Map(fonts.map((f) => [f.id, f]));
  const rows = ids.map((id) => byId.get(id)).filter(Boolean);
  const canPrice = canManageRelease(session);
  const filtering = q || category !== ALL || stage !== ALL || missing !== ALL;
  const reset = () => { setQ(''); setCategory(ALL); setStage(ALL); setMissing(ALL); };

  const finishPaste = ({ changed, held, undo: u }) => {
    setPaste(null);
    if (changed) setUndo(u);
    toast([changed ? t('inv.pasted', { count: changed }) : t('bulk.nothing'), held > 0 && t('inv.paste_held', { count: held })].filter(Boolean).join(' '), changed ? 'success' : 'info');
  };
  const revert = () => {
    const { restored, kept } = undoBulk(undo);
    setUndo(null);
    toast([t('bulk.undone', { count: restored }), kept > 0 && t('bulk.undo_kept', { count: kept })].filter(Boolean).join(' '), 'info');
  };
  const count = (id) => <span className="block font-mono text-[10px] font-normal text-ink-3 tabular-nums" title={t('inv.filled', { n: filled.get(id), total: fonts.length })}>{filled.get(id)}/{fonts.length}</span>;

  return (
    <div className="flex min-h-full flex-col lg:h-full">
      <PageHeader
        index={15}
        title={t('nav.inventory')}
        subtitle={t('inv.subtitle')}
        actions={
          fonts.length > 0 && (
            <>
              {undo && <Button onClick={revert}><RotateCcw className="size-4" aria-hidden="true" /> {t('bulk.undo')}</Button>}
              <Button variant="accent" onClick={() => setPaste({})}><ClipboardPaste className="size-4" aria-hidden="true" /> {t('inv.paste')}</Button>
            </>
          )
        }
      />
      {fonts.length === 0 ? (
        <div className="p-6">
          <Empty icon={FileType2} title={t('release.no_fonts')} action={<Button size="sm" variant="accent" onClick={() => navigate('catalog')}>{t('inv.open_catalog')}</Button>}>{t('catalog.empty_hint')}</Empty>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel-solid px-4 py-3 sm:px-6">
            <label className="relative block min-w-52 flex-1">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-4" aria-hidden="true" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('inv.search')} aria-label={t('inv.search')} className="h-9 w-full rounded-lg border border-line-strong bg-panel-2 pr-3 pl-9 text-sm focus:border-line-bright focus:outline-none" />
            </label>
            <select value={missing} onChange={(e) => setMissing(e.target.value)} aria-label={t('inv.missing')} className={cx(selectCls, 'max-w-60', missing !== ALL && 'border-chrome font-medium')}>
              <option value={ALL}>{t('inv.missing_all')}</option>
              {checks.map((c) => <option key={idOf(c)} value={idOf(c)}>{t('inv.missing_one', { name: labelOf(c), n: fonts.length - filled.get(idOf(c)) })}</option>)}
            </select>
            <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t('field.category')} className={selectCls}>
              <option value={ALL}>{t('catalog.all_categories')}</option>
              {[...PRESET_CATEGORIES, ...customCategories(fonts)].map((c) => <option key={c} value={c}>{categoryLabel(c, t)}</option>)}
            </select>
            <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label={t('field.stage')} className={selectCls}>
              <option value={ALL}>{t('catalog.all_stages')}</option>
              {STAGE_STATUS.map((s) => <option key={s} value={s}>{t(`stage.${s}`)}</option>)}
            </select>
            <span aria-live="polite" className="text-[11px] text-ink-3 tabular-nums">{t('catalog.count', { shown: rows.length, total: fonts.length })}</span>
            {filtering && <Button size="sm" variant="ghost" onClick={reset}><X className="size-3.5" aria-hidden="true" /> {t('empty.reset_filters')}</Button>}
          </div>

          {rows.length === 0 ? (
            <div className="p-6">
              <Empty icon={Search} title={t('catalog.no_match')} action={<Button size="sm" onClick={reset}>{t('empty.reset_filters')}</Button>}>{t('empty.filters_hint')}</Empty>
            </div>
          ) : (
            <div role="region" aria-label={t('nav.inventory')} tabIndex={0} className="relative h-[70vh] overflow-auto lg:h-auto lg:min-h-0 lg:flex-1">
              <table className="w-max min-w-full border-separate border-spacing-0 text-left text-xs">
                <thead className="text-[11px] text-ink-2">
                  <tr>
                    <th scope="col" className={cx(thCls, 'left-0 z-20 border-r pl-4 sm:pl-6')}>{t('inv.col_font')}</th>
                    <th scope="col" className={thCls}>{t('inv.col_category')}</th>
                    <th scope="col" className={cx(thCls, 'text-right')}>{t('inv.col_styles')}</th>
                    <th scope="col" className={cx(thCls, 'text-right')}>{t('inv.col_glyphs')}</th>
                    <th scope="col" className={thCls}>{t('inv.col_stage')}</th>
                    {PLAIN_COLUMNS.map((c) => <th key={c} scope="col" className={thCls}>{labelOf(c)}{count(c)}</th>)}
                    {columns.map((c) => <th key={c.id} scope="col" className={thCls}>{labelOf(c)}{count(c.id)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((f) => (
                    <Row key={f.id} font={f} columns={columns} {...facts.get(f.id)} canPrice={canPrice} navigate={navigate} onPasteMany={setPaste} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {paste && <PasteLinksDialog fonts={fonts} columns={columns} labelOf={labelOf} initial={paste} onClose={() => setPaste(null)} onDone={finishPaste} />}
    </div>
  );
}

const Row = memo(function Row({ font, columns, price, custom, glyphs, canPrice, navigate, onPasteMany }) {
  const { t, tError } = useI18n();
  const toast = useToast();
  const guard = (fn) => {
    try {
      fn();
      return true;
    } catch (err) {
      toast(tError(err), 'error');
      return false;
    }
  };
  const td = 'border-b border-line-soft px-1 py-1';
  const name = (label) => `${label} · ${font.name}`;
  return (
    <tr className="group hover:bg-panel-2">
      <th scope="row" className="sticky left-0 z-[5] border-r border-b border-line-soft border-r-line-strong bg-panel-solid py-1 pr-3 pl-4 font-normal sm:pl-6">
        <button type="button" onClick={() => navigate('catalog', font.id, 'details')} title={t('inv.open_font')} className="flex w-36 cursor-pointer items-center gap-2.5 text-left sm:w-52">
          <Thumb key={font.thumbnail_url ?? ''} url={font.thumbnail_url} />
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-medium text-ink group-hover:underline">{font.name}</span>
            <span className="block font-mono text-[10px] text-ink-4">{font.tracking_code}</span>
          </span>
        </button>
      </th>
      <td className={td}>
        <CategorySelect value={font.category} onChange={(c) => guard(() => updateFont(font.id, { category: c }))} className={cx(cellCls, 'w-32')} aria-label={name(t('inv.col_category'))} />
      </td>
      <td className={cx(td, 'px-2 text-right font-mono text-ink-2 tabular-nums')}>{font.styles?.length ?? 0}</td>
      <td className={cx(td, 'px-2 text-right font-mono text-ink-2 tabular-nums')}>{glyphs ?? '—'}</td>
      <td className={td}>
        <select value={font.stage_status} onChange={(e) => updateFont(font.id, { stage_status: e.target.value })} className={cx(cellCls, 'w-36')} aria-label={name(t('inv.col_stage'))}>
          {STAGE_STATUS.map((s) => <option key={s} value={s}>{t(`stage.${s}`)}</option>)}
        </select>
      </td>
      <td className={td}>
        {price == null ? (
          <span className="px-2 text-ink-4" title={t('inv.price_none')}>—</span>
        ) : (
          <span className="flex w-20 items-center" title={t(custom ? 'inv.price_custom' : 'inv.price_tier')}>
            <span className="pl-1 text-ink-4" aria-hidden="true">$</span>
            <TextCell col="price" value={String(price)} readOnly={!canPrice} inputMode="decimal" onSave={(v) => guard(() => saveDesktopPrice(font.id, v))} className={cx('px-1 font-mono tabular-nums', custom && 'font-semibold')} aria-label={name(t('inv.col_price'))} />
          </span>
        )}
      </td>
      <td className={td}>
        <input type="date" value={font.schedule?.target_launch_date ?? ''} onChange={(e) => updateSchedule(font.id, { target_launch_date: e.target.value || null })} className={cx(cellCls, 'w-32 font-mono')} aria-label={name(t('inv.col_launch'))} />
      </td>
      <td className={cx(td, 'text-center')}>
        <input type="checkbox" checked={font.has_demo === true} onChange={(e) => updateFont(font.id, { has_demo: e.target.checked })} className="size-4 cursor-pointer align-middle accent-white" aria-label={name(t('inv.col_demo'))} />
      </td>
      {columns.map((c) => {
        const url = linkOf(font, c);
        return (
          <td key={c.id} className={td}>
            <span className="flex w-44 items-center">
              <TextCell col={c.id} value={url} type="url" inputMode="url" placeholder="https://…" onSave={(v) => guard(() => saveLink(font.id, c, v))} onPasteMany={(text) => onPasteMany({ col: c.id, text })} aria-label={name(c.kind === 'field' ? t(`inv.col_${c.id}`) : c.name)} />
              {/^https?:\/\//i.test(url) && (
                <a href={url} target="_blank" rel="noreferrer noopener" className="shrink-0 rounded p-1 text-ink-3 hover:text-ink" title={t('channels.open_link')} aria-label={name(t('channels.open_link'))}>
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              )}
            </span>
          </td>
        );
      })}
    </tr>
  );
});

function Thumb({ url }) {
  const [broken, setBroken] = useState(false);
  const show = /^https?:\/\//i.test(url ?? '') && !broken;
  return (
    <span className="grid h-8 w-11 shrink-0 place-items-center overflow-hidden rounded bg-field text-ink-4 ring-1 ring-line">
      {show ? <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="size-full object-cover" /> : <ImageOff className="size-3.5" aria-hidden="true" />}
    </span>
  );
}

/** Sel teks ala spreadsheet: disimpan saat ditinggalkan, Enter turun satu baris, Esc membatalkan. */
function TextCell({ col, value, onSave, onPasteMany, className, ...props }) {
  const [bad, setBad] = useState(false);
  return (
    <input
      key={value}
      defaultValue={value}
      data-cell={col}
      aria-invalid={bad || undefined}
      title={value || undefined}
      onBlur={(e) => setBad(e.target.value.trim() !== value && !onSave(e.target.value))}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.currentTarget.value = value;
          e.currentTarget.blur();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const cells = [...e.currentTarget.closest('tbody').querySelectorAll('input[data-cell]')].filter((x) => x.dataset.cell === col);
          const next = cells[cells.indexOf(e.currentTarget) + (e.shiftKey ? -1 : 1)];
          if (next) {
            next.focus();
            next.select();
          } else e.currentTarget.blur();
        }
      }}
      onPaste={(e) => {
        const text = e.clipboardData.getData('text');
        if (!onPasteMany || !/\S\s*\n\s*\S/.test(text)) return;
        e.preventDefault();
        onPasteMany(text);
      }}
      className={cx(cellCls, bad && 'border-rose-400', className)}
      {...props}
    />
  );
}
