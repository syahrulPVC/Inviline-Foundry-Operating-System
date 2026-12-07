import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { useEntity } from '../hooks/useStore.js';
import { PRESET_CATEGORIES, CATEGORY_MAX_LENGTH, customCategories, categoryLabel, normalizeCategory } from '../data/categories.js';
import { cx } from './ui.jsx';

const CUSTOM = '__custom__';

/**
 * Dropdown kategori: preset (label sesuai bahasa) + kategori kustom yang sudah
 * dipakai di katalog + opsi "Kategori kustom…" yang membuka input teks.
 * onChange selalu menerima nilai yang sudah dinormalisasi.
 */
export default function CategorySelect({ value, onChange, className, inputClassName, ...rest }) {
  const { t } = useI18n();
  const fonts = useEntity('fonts');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const customs = customCategories(fonts, value ? [value] : []);

  function commit() {
    const v = normalizeCategory(draft);
    setEditing(false);
    setDraft('');
    if (v && v !== value) onChange(v);
  }

  if (editing) {
    return (
      <span className="inline-flex items-center gap-1">
        <input
          autoFocus
          value={draft}
          maxLength={CATEGORY_MAX_LENGTH}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              setEditing(false);
            }
          }}
          placeholder={t('category.custom_placeholder')}
          aria-label={t('category.custom_option')}
          className={cx(inputClassName ?? className, 'min-w-0')}
        />
        <button type="button" onClick={commit} title={t('common.save')} className="rounded p-1 text-emerald-700 hover:bg-emerald-50">
          <Check className="size-3.5" />
        </button>
        <button type="button" onClick={() => setEditing(false)} title={t('common.cancel')} className="rounded p-1 text-zinc-400 hover:bg-zinc-100">
          <X className="size-3.5" />
        </button>
      </span>
    );
  }

  return (
    <select
      value={value ?? ''}
      onChange={(e) => {
        if (e.target.value === CUSTOM) {
          setDraft('');
          setEditing(true);
        } else onChange(e.target.value);
      }}
      className={className}
      {...rest}
    >
      {!value && <option value="">—</option>}
      <optgroup label={t('category.group_preset')}>
        {PRESET_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {categoryLabel(c, t)}
          </option>
        ))}
      </optgroup>
      {customs.length > 0 && (
        <optgroup label={t('category.group_custom')}>
          {customs.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </optgroup>
      )}
      <option value={CUSTOM}>{t('category.custom_option')}</option>
    </select>
  );
}
