import { useState } from 'react';
import { FileText, RotateCcw, Tags, X } from 'lucide-react';
import { useEntity } from '../../hooks/useStore.js';
import { useSession } from '../../hooks/useAuth.js';
import { useI18n } from '../../i18n/index.jsx';
import { applyBulkCopy, applyBulkDetails, hasCopy, parseMoods, undoBulk } from '../../services/bulkService.js';
import { categoryLabel } from '../../data/categories.js';
import CategorySelect from '../CategorySelect.jsx';
import Dialog, { Field, inputCls } from '../Dialog.jsx';
import { useToast } from '../Toaster.jsx';
import { Button, cx } from '../ui.jsx';

const MOOD_IDEAS = ['elegant', 'modern', 'playful', 'bold', 'romantic', 'vintage', 'retro', 'minimal', 'luxury', 'handmade', 'cute', 'quirky'];

/** Bilah mode pilih: `chosen` = font terpilih yang sedang tampil, `shown` = semua hasil filter. */
export default function BulkBar({ chosen, shown, onSelect, onClose }) {
  const { t } = useI18n();
  const toast = useToast();
  const [dialog, setDialog] = useState(null); // 'details' | 'copy'
  const [undo, setUndo] = useState(null);

  const finish = (result, message) => {
    setDialog(null);
    if (result.changed) setUndo(result.undo);
    toast(result.changed ? message : t('bulk.nothing'), result.changed ? 'success' : 'info');
  };
  const revert = () => {
    const { restored, kept } = undoBulk(undo);
    setUndo(null);
    toast([t('bulk.undone', { count: restored }), kept > 0 && t('bulk.undo_kept', { count: kept })].filter(Boolean).join(' '), 'info');
  };

  return (
    <div role="region" aria-label={t('bulk.open')} className="flex w-full flex-wrap items-center gap-2 rounded-lg bg-steel px-3 py-2 ring-1 ring-line-strong">
      <span aria-live="polite" className="mr-1 text-sm font-semibold text-ink tabular-nums">{t('bulk.selected', { count: chosen.length })}</span>
      <Button size="sm" variant="ghost" disabled={!shown.length || chosen.length === shown.length} onClick={() => onSelect(shown.map((f) => f.id))}>{t('bulk.select_all', { count: shown.length })}</Button>
      <Button size="sm" variant="ghost" disabled={!chosen.length} onClick={() => onSelect([])}>{t('bulk.clear')}</Button>
      <span className="flex-1" />
      {undo && (
        <Button size="sm" onClick={revert}>
          <RotateCcw className="size-3.5" aria-hidden="true" /> {t('bulk.undo')}
        </Button>
      )}
      <Button size="sm" variant="accent" disabled={!chosen.length} onClick={() => setDialog('details')}>
        <Tags className="size-3.5" aria-hidden="true" /> {t('bulk.details')}
      </Button>
      <Button size="sm" variant="accent" disabled={!chosen.length} onClick={() => setDialog('copy')}>
        <FileText className="size-3.5" aria-hidden="true" /> {t('bulk.copy')}
      </Button>
      <Button size="sm" variant="ghost" onClick={onClose}>
        <X className="size-3.5" aria-hidden="true" /> {t('bulk.done')}
      </Button>
      {dialog === 'details' && <DetailsDialog fonts={chosen} onClose={() => setDialog(null)} onDone={(r) => { finish(r, t('bulk.details_saved', { count: r.changed })); if (r.changed) onSelect([]); }} />}
      {dialog === 'copy' && <CopyDialog fonts={chosen} onClose={() => setDialog(null)} onDone={(r) => finish(r, t('bulk.copy_saved', { count: r.changed, listings: r.listings }))} />}
    </div>
  );
}

function Chip({ on, children, ...props }) {
  return (
    <button type="button" aria-pressed={on} className={cx('cursor-pointer rounded-full px-2.5 py-1 text-xs ring-1 transition-colors duration-180', on ? 'bg-ink font-semibold text-forge ring-ink' : 'bg-field text-ink-2 ring-line-strong hover:text-ink')} {...props}>
      {children}
    </button>
  );
}

function DetailsDialog({ fonts, onClose, onDone }) {
  const { t } = useI18n();
  const all = useEntity('fonts');
  const [category, setCategory] = useState(null);
  const [text, setText] = useState('');
  const [remove, setRemove] = useState([]);
  const typed = parseMoods(text);
  const ideas = [...new Set([...all.flatMap((f) => f.mood_tags ?? []), ...MOOD_IDEAS])].slice(0, 30);
  const present = [...new Set(fonts.flatMap((f) => f.mood_tags ?? []))].sort();
  const flip = (list, x) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const now = [...fonts.reduce((m, f) => m.set(f.category, (m.get(f.category) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
  const save = (e) => {
    e.preventDefault();
    onDone(applyBulkDetails(fonts.map((f) => f.id), { category, addMoods: typed.filter((m) => !remove.includes(m)), removeMoods: remove }));
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('bulk.details_title', { count: fonts.length })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="bulk-details" variant="accent" disabled={!category && !typed.length && !remove.length}>{t('bulk.apply', { count: fonts.length })}</Button>
        </>
      }
    >
      <form id="bulk-details" onSubmit={save} className="space-y-5">
        <Field label={t('bulk.category')} hint={t('bulk.category_hint', { list: now.map(([c, n]) => `${categoryLabel(c, t)} ${n}`).join(', ') })}>
          <CategorySelect value={category} onChange={(c) => setCategory(c || null)} className={inputCls} aria-label={t('bulk.category')} />
        </Field>
        <div>
          <Field label={t('bulk.moods')} hint={t('field.comma_hint')}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="elegant, wedding" className={inputCls} />
          </Field>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {ideas.map((m) => (
              <Chip key={m} on={typed.includes(m)} onClick={() => setText(flip(typed, m).join(', '))}>{m}</Chip>
            ))}
          </div>
        </div>
        {present.length > 0 && (
          <div>
            <p className="text-xs font-medium text-ink-2">{t('bulk.remove_moods')}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {present.map((m) => (
                <Chip key={m} on={remove.includes(m)} onClick={() => setRemove(flip(remove, m))}>{m}</Chip>
              ))}
            </div>
          </div>
        )}
      </form>
    </Dialog>
  );
}

function CopyDialog({ fonts, onClose, onDone }) {
  const { t } = useI18n();
  const session = useSession();
  const kits = useEntity('marketing_kits');
  const [skip, setSkip] = useState(true);
  const [listing, setListing] = useState(true);
  const having = fonts.filter((f) => hasCopy(kits.find((k) => k.font_id === f.id))).length;
  const bare = fonts.filter((f) => !f.mood_tags?.length).length;
  const count = skip ? fonts.length - having : fonts.length;
  const check = 'mt-0.5 size-4 shrink-0 accent-white';
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('bulk.copy_title', { count: fonts.length })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="accent" disabled={!count} onClick={() => onDone(applyBulkCopy(fonts.map((f) => f.id), { skipExisting: skip, listing, by: session?.email ?? null, role: session?.role ?? null }))}>{t('bulk.copy_apply', { count })}</Button>
        </>
      }
    >
      <div className="space-y-4 text-sm text-ink-2">
        <p>{t('bulk.copy_intro')}</p>
        {bare > 0 && <p className="rounded-lg bg-field px-3 py-2.5 text-[13px] ring-1 ring-line-strong">{t('bulk.copy_bare', { count: bare })}</p>}
        <label className="flex cursor-pointer gap-2.5">
          <input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} className={check} />
          <span>{t('bulk.copy_skip', { count: having })}</span>
        </label>
        <label className="flex cursor-pointer gap-2.5">
          <input type="checkbox" checked={listing} onChange={(e) => setListing(e.target.checked)} className={check} />
          <span>{t('bulk.copy_listing')}</span>
        </label>
      </div>
    </Dialog>
  );
}
