import { useState } from 'react';
import { Send, CheckCircle2, Circle, Trash2, AlertTriangle, StickyNote, ArrowRightLeft } from 'lucide-react';
import storage from '../services/storageService.js';
import { useEntity } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { NOTE_TYPES } from '../data/schema.js';
import { PageHeader, Card, Button, Empty, cx } from '../components/ui.jsx';
import { groupQcAlerts, splitUnicodeDetail } from '../services/qcAlerts.js';

const TYPE_META = {
  NOTE: { icon: StickyNote, cls: 'bg-steel text-ink-2' },
  QC_ALERT: { icon: AlertTriangle, cls: 'bg-rose-500/15 text-rose-300' },
  HANDOVER: { icon: ArrowRightLeft, cls: 'bg-amber-500/15 text-amber-200' },
};

export default function SharedNotes({ navigate }) {
  const { t, fmtDateTime } = useI18n();
  const notes = useEntity('handover_notes');
  const fonts = useEntity('fonts');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [fontFilter, setFontFilter] = useState('ALL');
  const [showResolved, setShowResolved] = useState(false);
  const [draft, setDraft] = useState({ body: '', type: 'NOTE', font_id: '', author: storage.getPref('author', '') });

  const list = notes
    .filter((n) => (typeFilter === 'ALL' || n.type === typeFilter) && (fontFilter === 'ALL' || (n.font_id ?? 'NONE') === fontFilter) && (showResolved || !n.resolved))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const groups = groupQcAlerts(list, (id) => fonts.find((f) => f.id === id)?.tracking_code);

  function submit(e) {
    e.preventDefault();
    if (!draft.body.trim()) return;
    storage.setPref('author', draft.author);
    storage.create('handover_notes', {
      font_id: draft.font_id || null,
      type: draft.type,
      author: draft.author.trim() || t('notes.anonymous'),
      body: draft.body.trim(),
      resolved: false,
      related_job_id: null,
      system: null,
    });
    setDraft((d) => ({ ...d, body: '' }));
  }

  const setResolved = (group, resolved) => group.notes.forEach((n) => storage.update('handover_notes', n.id, { resolved }));

  function removeGroup(group) {
    const n = group.notes.length;
    if (!window.confirm(n > 1 ? t('notes.delete_group_confirm', { n }) : t('notes.delete_confirm'))) return;
    group.notes.forEach((x) => storage.remove('handover_notes', x.id));
  }

  const fontLabel = (id) => {
    const f = fonts.find((x) => x.id === id);
    return f ? `${f.tracking_code} · ${f.name}` : null;
  };

  return (
    <div>
      <PageHeader index={5} title={t('nav.notes')} subtitle={t('notes.subtitle')} />
      <div className="grid gap-6 p-8 xl:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {['ALL', ...NOTE_TYPES].map((type) => (
              <button
                key={type}
                onClick={() => setTypeFilter(type)}
                className={cx('rounded-full px-3 py-1 text-xs font-medium', typeFilter === type ? 'bg-chrome text-forge' : 'bg-panel text-ink-2 ring-1 ring-line hover:bg-panel-2')}
              >
                {type === 'ALL' ? t('common.all') : t(`note_type.${type}`)}
              </button>
            ))}
            <select value={fontFilter} onChange={(e) => setFontFilter(e.target.value)} className="h-7 rounded-md border border-line-strong bg-field px-2 text-xs" aria-label={t('notes.related_font')}>
              <option value="ALL">{t('notes.all_fonts')}</option>
              <option value="NONE">{t('notes.general_filter')}</option>
              {fonts.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.tracking_code} · {f.name}
                </option>
              ))}
            </select>
            <label className="ml-auto flex items-center gap-1.5 text-xs text-ink-2">
              <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} className="accent-lime-400" /> {t('notes.show_resolved')}
            </label>
          </div>

          {list.length === 0 && (
            <Empty icon={StickyNote} title={t('notes.empty')}>
              {t('notes.empty_hint')}
            </Empty>
          )}
          {groups.map((group) => {
            const n = group.note;
            const meta = TYPE_META[n.type] ?? TYPE_META.NOTE;
            const Icon = meta.icon;
            return (
              <article key={group.key} className={cx('rounded-xl border bg-panel p-4 shadow-sm', n.resolved ? 'border-line opacity-60' : n.type === 'QC_ALERT' ? 'border-rose-500/30' : 'border-line')}>
                <header className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={cx('flex items-center gap-1 rounded-full px-2 py-0.5 font-medium', meta.cls)}>
                    <Icon className="size-3" /> {t(`note_type.${n.type}`)}
                  </span>
                  {n.font_id && fontLabel(n.font_id) && (
                    <button onClick={() => navigate('catalog', n.font_id)} className="font-mono text-[11px] font-semibold text-ink-2 hover:underline">
                      {fontLabel(n.font_id)}
                    </button>
                  )}
                  <span className="text-ink-4">
                    {n.author} · {fmtDateTime(n.created_at)}
                  </span>
                  {group.notes.length > 1 && (
                    <span className="rounded-full bg-steel px-2 py-0.5 text-[11px] font-medium text-ink-2" title={t('notes.merged_hint')}>
                      {t('notes.merged', { n: group.notes.length })}
                    </span>
                  )}
                  <div className="ml-auto flex items-center gap-1">
                    <button
                      onClick={() => setResolved(group, !n.resolved)}
                      className="flex items-center gap-1 rounded px-2 py-1 text-ink-3 hover:bg-steel hover:text-ink"
                    >
                      {n.resolved ? <CheckCircle2 className="size-3.5 text-emerald-400" /> : <Circle className="size-3.5" />}
                      {n.resolved ? t('notes.resolved') : t('notes.mark_resolved')}
                    </button>
                    <button
                      onClick={() => removeGroup(group)}
                      className="rounded p-1 text-ink-4 hover:bg-rose-500/10 hover:text-rose-400"
                      aria-label={t('common.delete')}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </header>
                {group.rules ? <QcRules group={group} /> : <NoteLines body={n.body} />}
              </article>
            );
          })}
        </div>

        <Card title={t('notes.write')} className="self-start xl:sticky xl:top-6">
          <form onSubmit={submit} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="font-medium text-ink-2">{t('notes.type')}</span>
                <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })} className="mt-1 h-8 w-full rounded-md border border-line-strong px-2">
                  {NOTE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`note_type.${type}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="font-medium text-ink-2">{t('notes.author')}</span>
                <input value={draft.author} onChange={(e) => setDraft({ ...draft, author: e.target.value })} placeholder={t('notes.author_placeholder')} className="mt-1 h-8 w-full rounded-md border border-line-strong px-2" />
              </label>
            </div>
            <label className="block">
              <span className="font-medium text-ink-2">{t('notes.related_font')}</span>
              <select value={draft.font_id} onChange={(e) => setDraft({ ...draft, font_id: e.target.value })} className="mt-1 h-8 w-full rounded-md border border-line-strong px-2">
                <option value="">{t('notes.general_option')}</option>
                {fonts.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.tracking_code} · {f.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-medium text-ink-2">{t('notes.body')}</span>
              <textarea value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={5} className="mt-1 w-full rounded-md border border-line-strong p-2 text-sm" placeholder={t('notes.body_placeholder')} />
            </label>
            <Button type="submit" variant="primary" className="w-full" disabled={!draft.body.trim()}>
              <Send className="size-4" /> {t('notes.save')}
            </Button>
            <p className="text-[11px] text-ink-4">{t('notes.auto_alert_hint')}</p>
          </form>
        </Card>
      </div>
    </div>
  );
}

/** Teks dengan daftar Unicode panjang diciutkan; tombol membuka sisanya. */
function CollapsibleDetail({ text }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { head, tail, hidden } = splitUnicodeDetail(text);
  if (!hidden) return text;
  return (
    <>
      {head}
      {open ? tail : ' … '}{' '}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="cursor-pointer rounded bg-steel px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-ink-2 hover:bg-steel-2 hover:text-ink"
      >
        {open ? t('notes.unicode_less') : t('notes.unicode_more', { n: hidden })}
      </button>
    </>
  );
}

/** Alert X-Ray yang sudah dideduplikasi: satu baris per rule. */
function QcRules({ group }) {
  const { t, tNote } = useI18n();
  const sys = group.note.system;
  return (
    <div className="mt-2 text-sm text-ink">
      <p>{t('notes.xray_fail_head', { code: sys.tracking_code, name: sys.font_name, style: sys.style_name ?? '', version: sys.version })}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {group.rules.map((r) => (
          <li key={r.rule} className="break-words">
            <CollapsibleDetail text={tNote({ level: 'error', ...r.error })} />
            {r.version !== sys.version && <span className="ml-1.5 font-mono text-[11px] text-ink-4">v{r.version}</span>}
            {r.count > 1 && (
              <span className="ml-1.5 font-mono text-[11px] text-ink-3" title={t('notes.rule_repeat', { n: r.count })}>
                ×{r.count}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Catatan manual / alert lama tanpa data terstruktur: apa adanya, per baris. */
function NoteLines({ body }) {
  return (
    <div className="mt-2 text-sm break-words whitespace-pre-wrap text-ink">
      {String(body ?? '').split('\n').map((line, i) => (
        <p key={i} className="min-h-[1lh]">
          <CollapsibleDetail text={line} />
        </p>
      ))}
    </div>
  );
}
