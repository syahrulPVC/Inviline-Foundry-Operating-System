import { useState } from 'react';
import { ExternalLink, ImageOff } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { cx } from '../ui.jsx';

export const cellCls = 'h-8 w-full rounded border border-transparent bg-transparent px-2 text-xs text-ink hover:border-line-strong focus:border-line-bright focus:bg-field focus:outline-none';
export const isLink = (url) => /^https?:\/\//i.test(url ?? '');

/** Ikon buka link di tab baru; tidak tampil bila link kosong. */
export function OpenLink({ url, label }) {
  const { t } = useI18n();
  if (!isLink(url)) return null;
  const text = `${t('channels.open_link')} · ${label}`;
  return (
    <a href={url} target="_blank" rel="noreferrer noopener" className="shrink-0 rounded p-1 text-ink-3 hover:text-ink" title={text} aria-label={text}>
      <ExternalLink className="size-3.5" aria-hidden="true" />
    </a>
  );
}

/** Beri `key={url}` di pemanggil supaya status gagal-muat ikut direset. */
export function Thumb({ url, className = 'h-8 w-11' }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={cx('grid shrink-0 place-items-center overflow-hidden rounded bg-field text-ink-4 ring-1 ring-line', className)}>
      {isLink(url) && !broken ? <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="size-full object-cover" /> : <ImageOff className="size-3.5" aria-hidden="true" />}
    </span>
  );
}

/** Sel teks ala spreadsheet: disimpan saat ditinggalkan, Enter turun satu baris, Esc membatalkan. */
export function TextCell({ col, value, onSave, onPasteMany, className, ...props }) {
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
          const cells = [...(e.currentTarget.closest('tbody')?.querySelectorAll('input[data-cell]') ?? [])].filter((x) => x.dataset.cell === col);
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
