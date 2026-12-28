import { inputCls } from '../Dialog.jsx';
import { cx } from '../ui.jsx';

/** Input harga USD. Nilai kosong = null, ditolak saat disimpan. */
export default function PriceInput({ value, onChange, ...props }) {
  return (
    <input
      type="number"
      min={1}
      step="any"
      inputMode="decimal"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      className={cx(inputCls, 'font-mono tabular-nums')}
      {...props}
    />
  );
}
