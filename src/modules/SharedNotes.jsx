import { useState } from 'react';
import { Send, CheckCircle2, Circle, Trash2, AlertTriangle, StickyNote, ArrowRightLeft } from 'lucide-react';
import storage from '../services/storageService.js';
import { useEntity } from '../hooks/useStore.js';
import { useI18n } from '../i18n/index.jsx';
import { NOTE_TYPES } from '../data/schema.js';
import { PageHeader, Card, Button, Empty, cx } from '../components/ui.jsx';
import { NoteBodyText } from './ControlRoom.jsx';

const TYPE_META = {
  NOTE: { icon: StickyNote, cls: 'bg-zinc-100 text-zinc-700' },
  QC_ALERT: { icon: AlertTriangle, cls: 'bg-rose-100 text-rose-700' },
  HANDOVER: { icon: ArrowRightLeft, cls: 'bg-amber-100 text-amber-800' },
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
                className={cx('rounded-full px-3 py-1 text-xs font-medium', typeFilter === type ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-600 ring-1 ring-zinc-200 hover:bg-zinc-50')}
              >
                {type === 'ALL' ? t('common.all') : t(`note_type.${type}`)}
              </button>
            ))}
            <select value={fontFilter} onChange={(e) => setFontFilter(e.target.value)} className="h-7 rounded-md border border-zinc-300 bg-white px-2 text-xs" aria-label={t('notes.related_font')}>
              <option value="ALL">{t('notes.all_fonts')}</option>
              <option value="NONE">{t('notes.general_filter')}</option>
              {fonts.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.tracking_code} · {f.name}
                </option>
              ))}
            </select>
            <label className="ml-auto flex items-center gap-1.5 text-xs text-zinc-600">
              <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} className="accent-zinc-900" /> {t('notes.show_resolved')}
            </label>
          </div>

          {list.length === 0 && <Empty icon={StickyNote} title={t('notes.empty')} />}
          {list.map((n) => {
            const meta = TYPE_META[n.type] ?? TYPE_META.NOTE;
            const Icon = meta.icon;
            return (
              <article key={n.id} className={cx('rounded-xl border bg-white p-4 shadow-sm', n.resolved ? 'border-zinc-200 opacity-60' : n.type === 'QC_ALERT' ? 'border-rose-200' : 'border-zinc-200')}>
                <header className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={cx('flex items-center gap-1 rounded-full px-2 py-0.5 font-medium', meta.cls)}>
                    <Icon className="size-3" /> {t(`note_type.${n.type}`)}
                  </span>
                  {n.font_id && fontLabel(n.font_id) && (
                    <button onClick={() => navigate('catalog', n.font_id)} className="font-mono text-[11px] font-semibold text-zinc-600 hover:underline">
                      {fontLabel(n.font_id)}
                    </button>
                  )}
                  <span className="text-zinc-400">
                    {n.author} · {fmtDateTime(n.created_at)}
                  </span>
                  <div className="ml-auto flex items-center gap-1">
                    <button
                      onClick={() => storage.update('handover_notes', n.id, { resolved: !n.resolved })}
                      className="flex items-center gap-1 rounded px-2 py-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      {n.resolved ? <CheckCircle2 className="size-3.5 text-emerald-600" /> : <Circle className="size-3.5" />}
                      {n.resolved ? t('notes.resolved') : t('notes.mark_resolved')}
                    </button>
                    <button
                      onClick={() => window.confirm(t('notes.delete_confirm')) && storage.remove('handover_notes', n.id)}
                      className="rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={t('common.delete')}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </header>
                <p className="mt-2 whitespace-pre-line text-sm text-zinc-800">
                  <NoteBodyText note={n} />
                </p>
              </article>
            );
          })}
        </div>

        <Card title={t('notes.write')} className="self-start xl:sticky xl:top-6">
          <form onSubmit={submit} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="font-medium text-zinc-600">{t('notes.type')}</span>
                <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })} className="mt-1 h-8 w-full rounded-md border border-zinc-300 px-2">
                  {NOTE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`note_type.${type}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="font-medium text-zinc-600">{t('notes.author')}</span>
                <input value={draft.author} onChange={(e) => setDraft({ ...draft, author: e.target.value })} placeholder={t('notes.author_placeholder')} className="mt-1 h-8 w-full rounded-md border border-zinc-300 px-2" />
              </label>
            </div>
            <label className="block">
              <span className="font-medium text-zinc-600">{t('notes.related_font')}</span>
              <select value={draft.font_id} onChange={(e) => setDraft({ ...draft, font_id: e.target.value })} className="mt-1 h-8 w-full rounded-md border border-zinc-300 px-2">
                <option value="">{t('notes.general_option')}</option>
                {fonts.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.tracking_code} · {f.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-medium text-zinc-600">{t('notes.body')}</span>
              <textarea value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={5} className="mt-1 w-full rounded-md border border-zinc-300 p-2 text-sm" placeholder={t('notes.body_placeholder')} />
            </label>
            <Button type="submit" variant="primary" className="w-full" disabled={!draft.body.trim()}>
              <Send className="size-4" /> {t('notes.save')}
            </Button>
            <p className="text-[11px] text-zinc-400">{t('notes.auto_alert_hint')}</p>
          </form>
        </Card>
      </div>
    </div>
  );
}
