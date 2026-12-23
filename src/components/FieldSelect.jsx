import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cx } from './ui.jsx';
import { fieldCls } from './submissions/shared.jsx';

/**
 * Dropdown form berlabel (pola ARIA "select-only combobox"). Daftarnya ikut alur dokumen, bukan melayang:
 * field & teks bantuan di bawahnya bergeser turun, tidak tertutup, dan tidak terpotong kartu/dialog.
 * @param {{ label: string, value: string, options: { value: string, label: string }[], onChange: (value: string) => void, disabled?: boolean }} props
 */
export default function FieldSelect({ label, value, options, onChange, disabled }) {
  const id = useId();
  const rootRef = useRef(null);
  const listRef = useRef(null);
  const typed = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const selected = options.findIndex((o) => o.value === value);
  const shown = open && !disabled;

  // `click`, bukan `mousedown`: bila daftar menutup lebih dulu, target klik di bawahnya sudah bergeser.
  useEffect(() => {
    if (!shown) return undefined;
    listRef.current?.scrollIntoView({ block: 'nearest' });
    const close = (e) => !rootRef.current?.contains(e.target) && setOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [shown]);

  const show = (index = selected) => {
    setActive(Math.max(index, 0));
    setOpen(true);
  };
  const pick = (index) => {
    setOpen(false);
    if (options[index] && index !== selected) onChange(options[index].value);
  };
  const typeahead = (key) => {
    const now = Date.now();
    const text = (now - typed.current.at < 600 ? typed.current.text : '') + key.toLowerCase();
    typed.current = { text, at: now };
    const from = shown ? active : Math.max(selected, 0);
    // Satu huruf → opsi berikutnya; beberapa huruf → opsi yang sama tetap boleh cocok.
    const order = options.map((_, i) => (from + i + (text.length === 1 ? 1 : 0)) % options.length);
    const hit = order.find((i) => options[i].label.toLowerCase().startsWith(text));
    if (hit !== undefined) show(hit);
  };

  const onKeyDown = (e) => {
    if (e.ctrlKey || e.metaKey) return;
    const last = options.length - 1;
    const move = { ArrowDown: Math.min(active + 1, last), ArrowUp: Math.max(active - 1, 0), Home: 0, End: last }[e.key];
    if (move !== undefined) {
      if (shown) setActive(move);
      else show(e.key === 'Home' || e.key === 'End' ? move : selected);
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (shown) pick(active);
      else show();
    } else if (e.key === 'Escape' && shown) setOpen(false);
    else if (e.key === 'Tab') {
      if (shown) pick(active);
      return;
    } else if (e.key.length === 1 && !e.altKey) typeahead(e.key);
    else return;
    // Jangan teruskan ke Dialog (Esc) atau Quick Find (F).
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div ref={rootRef} className="min-w-0 text-xs font-medium text-ink-2">
      <label id={`${id}-label`} htmlFor={id}>{label}</label>
      <button
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        aria-labelledby={`${id}-label`}
        aria-activedescendant={shown ? `${id}-${active}` : undefined}
        disabled={disabled}
        onClick={() => (shown ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        className={cx(fieldCls, 'mt-1.5 flex items-center justify-between gap-2 text-left hover:border-line-bright disabled:cursor-not-allowed disabled:text-ink-4')}
      >
        <span className="min-w-0 truncate">{options[selected]?.label ?? '—'}</span>
        <ChevronDown className={cx('size-4 shrink-0 text-ink-3', shown && 'rotate-180')} aria-hidden="true" />
      </button>
      {shown && (
        <ul ref={listRef} id={`${id}-list`} role="listbox" aria-labelledby={`${id}-label`} className="mt-1 rounded-lg border border-line-control bg-field p-1">
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === selected}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => i !== active && setActive(i)}
              onClick={() => pick(i)}
              className={cx('flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-2 text-sm', i === active ? 'bg-steel-2 text-ink ring-1 ring-line-bright ring-inset' : 'text-ink-2', i === selected && 'font-semibold text-ink')}
            >
              {o.label}
              {i === selected && <Check className="size-4 shrink-0" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
