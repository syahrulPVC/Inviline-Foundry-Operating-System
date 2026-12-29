import { memo, useEffect, useMemo, useState } from 'react';
import { ClipboardPaste, RotateCcw, Search } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { useEntity, usePrefValue } from '../../hooks/useStore.js';
import { useSession } from '../../hooks/useAuth.js';
import { STAGE_STATUS } from '../../data/schema.js';
import { updateFont, updateSchedule } from '../../services/catalogService.js';
import { canManageRelease, POLICY_PREF, RULES_PREF } from '../../services/releaseGate.js';
import { inventoryFacts, isFilled, linkColumns, linkOf, PLAIN_COLUMNS, saveDesktopPrice, saveLink, undoBulk } from '../../services/inventoryService.js';
import storage from '../../services/storageService.js';
import CategorySelect from '../CategorySelect.jsx';
import QuickJump from '../QuickJump.jsx';
import { useToast } from '../Toaster.jsx';
import { Button, cx, Empty } from '../ui.jsx';
import { cellCls, OpenLink, TextCell, Thumb } from './cells.jsx';
import PasteLinksDialog from './PasteLinksDialog.jsx';

const ALL = 'ALL';
const readPricing = () => JSON.stringify([storage.getPref(POLICY_PREF, null), storage.getPref(RULES_PREF, null)]);
const selectCls = 'h-9 rounded-md border border-line-strong bg-field px-2 text-xs';
const thCls = 'sticky top-0 z-10 border-b border-line-strong bg-panel-solid px-2 py-2 align-bottom font-medium whitespace-nowrap';

/**
 * Tampilan tabel Katalog: sel bisa diisi langsung, dengan data yang sama seperti board lain.
 * `shown` = font hasil filter Katalog; `filterKey` berubah saat filter Katalog diubah.
 * `missing` = id kolom yang disaring "belum ada" (dari tautan Ringkasan / pilihan di sini).
 */
export default function InventoryTable({ shown, filterKey, missing, onMissing, onReset, navigate }) {
  const { t } = useI18n();
  const toast = useToast();
  const session = useSession();
  const fonts = useEntity('fonts');
  const releases = useEntity('font_releases_and_xray');
  const pricing = usePrefValue(readPricing);
  const [ids, setIds] = useState(null);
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
  const missingCol = checks.find((c) => idOf(c) === missing);
  useEffect(() => {
    setIds(shown.filter((f) => !missingCol || !isFilled(f, missingCol, facts.get(f.id))).map((f) => f.id));
  }, [filterKey, missing, fonts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const byId = new Map(fonts.map((f) => [f.id, f]));
  const rows = (ids ?? []).map((id) => byId.get(id)).filter(Boolean);
  const canPrice = canManageRelease(session);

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
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 sm:px-6">
        <select value={missingCol ? missing : ALL} onChange={(e) => onMissing(e.target.value === ALL ? null : e.target.value)} aria-label={t('inv.missing')} className={cx(selectCls, 'max-w-60', missingCol && 'border-chrome font-medium')}>
          <option value={ALL}>{t('inv.missing_all')}</option>
          {checks.map((c) => <option key={idOf(c)} value={idOf(c)}>{t('inv.missing_one', { name: labelOf(c), n: fonts.length - filled.get(idOf(c)) })}</option>)}
        </select>
        <span aria-live="polite" className="flex-1 text-[11px] text-ink-3 tabular-nums">{missingCol ? t('catalog.count', { shown: rows.length, total: fonts.length }) : ''}</span>
        {undo && <Button size="sm" onClick={revert}><RotateCcw className="size-3.5" aria-hidden="true" /> {t('bulk.undo')}</Button>}
        <Button size="sm" onClick={() => setPaste({})}><ClipboardPaste className="size-3.5" aria-hidden="true" /> {t('inv.paste')}</Button>
      </div>
      {ids && rows.length === 0 ? (
        <div className="p-6">
          <Empty icon={Search} title={t('catalog.no_match')} action={<Button size="sm" onClick={onReset}>{t('empty.reset_filters')}</Button>}>{t('empty.filters_hint')}</Empty>
        </div>
      ) : (
            <div role="region" aria-label={t('inv.title')} tabIndex={0} className="relative h-[70vh] overflow-auto lg:h-auto lg:min-h-0 lg:flex-1">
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
                    <th scope="col" className={thCls}>{t('inv.col_boards')}</th>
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
              <OpenLink url={url} label={name(c.kind === 'field' ? t(`inv.col_${c.id}`) : c.name)} />
            </span>
          </td>
        );
      })}
      <td className={cx(td, 'pr-4')}>
        <QuickJump font={font} navigate={navigate} compact className="w-max flex-nowrap" />
      </td>
    </tr>
  );
});
