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
    <div ref={ref} data-dialog-root className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/70 p-4 pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} className={cx('metal-panel w-full rounded-xl bg-panel shadow-2xl ring-1 ring-line-strong', widths[size])}>
        <header className={cx('flex items-center justify-between gap-3 rounded-t-xl border-b px-5 py-3.5', tone === 'danger' ? 'border-rose-500/20 bg-rose-500/10' : 'border-line-soft')}>
          <h2 className={cx('text-sm font-semibold', tone === 'danger' ? 'text-rose-200' : 'text-ink')}>{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-ink-4 hover:bg-steel hover:text-ink-2">
            <X className="size-4" />
          </button>
        </header>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex items-center justify-end gap-2 rounded-b-xl border-t border-line-soft bg-panel-2 px-5 py-3">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, hint, error, children, className }) {
  return (
    <label className={cx('block text-xs', className)}>
      <span className="font-medium text-ink-2">{label}</span>
      <div className="mt-1">{children}</div>
      {error ? <span className="mt-1 block text-[11px] text-rose-400">{error}</span> : hint ? <span className="mt-1 block text-[11px] text-ink-4">{hint}</span> : null}
    </label>
  );
}

export const inputCls = 'h-8 w-full rounded-md border border-line-strong bg-field px-2 text-sm focus:border-line-bright focus:outline-none';
