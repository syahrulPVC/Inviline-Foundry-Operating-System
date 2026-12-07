import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cx } from './ui.jsx';

/**
 * Modal sederhana: Esc / klik backdrop untuk menutup. Dirender lewat portal ke
 * <body> sehingga dialog bertumpuk (mis. review style di dalam Tambah Font)
 * tidak terpotong; Esc hanya menutup dialog paling atas.
 */
export default function Dialog({ open, onClose, title, children, footer, size = 'md', tone }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      const all = document.querySelectorAll('[data-dialog-root]');
      if (all[all.length - 1] === ref.current) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const widths = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' };
  return createPortal(
    <div ref={ref} data-dialog-root className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-zinc-950/50 p-4 pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} className={cx('w-full rounded-xl bg-white shadow-2xl', widths[size])}>
        <header className={cx('flex items-center justify-between gap-3 rounded-t-xl border-b px-5 py-3.5', tone === 'danger' ? 'border-rose-100 bg-rose-50' : 'border-zinc-100')}>
          <h2 className={cx('text-sm font-semibold', tone === 'danger' ? 'text-rose-800' : 'text-zinc-900')}>{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700">
            <X className="size-4" />
          </button>
        </header>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex items-center justify-end gap-2 rounded-b-xl border-t border-zinc-100 bg-zinc-50 px-5 py-3">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, hint, error, children, className }) {
  return (
    <label className={cx('block text-xs', className)}>
      <span className="font-medium text-zinc-600">{label}</span>
      <div className="mt-1">{children}</div>
      {error ? <span className="mt-1 block text-[11px] text-rose-600">{error}</span> : hint ? <span className="mt-1 block text-[11px] text-zinc-400">{hint}</span> : null}
    </label>
  );
}

export const inputCls = 'h-8 w-full rounded-md border border-zinc-300 bg-white px-2 text-sm focus:border-zinc-500 focus:outline-none';
