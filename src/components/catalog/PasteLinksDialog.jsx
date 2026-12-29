import { useMemo, useState } from 'react';
import { useI18n } from '../../i18n/index.jsx';
import { applyLinks, parseLinks } from '../../services/inventoryService.js';
import Dialog, { Field, inputCls } from '../Dialog.jsx';
import { Button, cx } from '../ui.jsx';

/** Tempel daftar link untuk satu kolom, periksa pasangan fontnya, lalu simpan sekaligus. */
export default function PasteLinksDialog({ fonts, columns, labelOf, initial, onClose, onDone }) {
  const { t } = useI18n();
  const [colId, setColId] = useState(initial?.col ?? columns[0].id);
  const [text, setText] = useState(initial?.text ?? '');
  const [picks, setPicks] = useState({});
  const [live, setLive] = useState(false);
  const col = columns.find((c) => c.id === colId) ?? columns[0];
  const rows = useMemo(() => parseLinks(text, col, fonts, picks), [text, col, fonts, picks]);
  const sorted = useMemo(() => [...fonts].sort((a, b) => a.name.localeCompare(b.name)), [fonts]);
  const isChannel = col.kind === 'channel';
  const count = rows.filter((r) => r.status === 'NEW' || r.status === 'REPLACE' || (isChannel && live && r.status === 'SAME')).length;
  const unknown = rows.filter((r) => r.status === 'NO_FONT').length;

  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title={t('inv.paste_title')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="accent" disabled={!count} onClick={() => onDone(applyLinks(col, rows, { live: isChannel && live }))}>{t('inv.paste_save', { count })}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('inv.paste_column')}>
          <select value={col.id} onChange={(e) => setColId(e.target.value)} className={inputCls}>
            {columns.map((c) => <option key={c.id} value={c.id}>{labelOf(c)}</option>)}
          </select>
        </Field>
        <Field label={t('inv.paste_text')} hint={t('inv.paste_hint')}>
          <textarea
            autoFocus
            rows={6}
            value={text}
            onChange={(e) => { setText(e.target.value); setPicks({}); }}
            placeholder={'https://creativemarket.com/…/cuppy-funny\nMozes, https://gumroad.com/l/…'}
            className={cx(inputCls, 'h-auto py-1.5 font-mono text-xs')}
          />
        </Field>
        {isChannel && (
          <label className="flex cursor-pointer gap-2.5 text-[13px] text-ink-2">
            <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-white" />
            <span>{t('inv.paste_live')}</span>
          </label>
        )}
        {rows.length > 0 && (
          <div>
            <p aria-live="polite" className="text-xs text-ink-2">
              {t('inv.paste_summary', { count: rows.length, ok: rows.length - unknown - rows.filter((r) => r.status === 'BAD_LINK').length })}
              {unknown > 0 && ` ${t('inv.paste_unknown', { count: unknown })}`}
            </p>
            <ul className="mt-2 max-h-64 divide-y divide-line-soft overflow-y-auto rounded-lg ring-1 ring-line-strong">
              {rows.map((r) => (
                <li key={r.i} className="grid gap-x-3 gap-y-1 px-3 py-2 text-xs sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] sm:items-center">
                  {r.status === 'BAD_LINK' ? (
                    <span className="text-ink-4">—</span>
                  ) : r.status === 'NO_FONT' || picks[r.i] ? (
                    <select value={picks[r.i] ?? ''} onChange={(e) => setPicks({ ...picks, [r.i]: e.target.value || undefined })} aria-label={t('inv.paste_pick')} className={cx(inputCls, 'h-7 text-xs')}>
                      <option value="">{t('inv.paste_pick')}</option>
                      {sorted.map((f) => <option key={f.id} value={f.id}>{f.name} · {f.tracking_code}</option>)}
                    </select>
                  ) : (
                    <span className="truncate font-medium text-ink">{r.font.name} <span className="font-mono text-[10px] font-normal text-ink-4">{r.font.tracking_code}</span></span>
                  )}
                  <span className="truncate font-mono text-[11px] text-ink-3" title={r.old ? `${r.old} → ${r.url}` : r.url || r.raw}>{r.url || r.raw}</span>
                  <span className={cx('text-[11px]', r.status === 'NEW' || r.status === 'REPLACE' ? 'font-medium text-ink' : 'text-ink-3')}>{t(`inv.row_${r.status}`)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Dialog>
  );
}
