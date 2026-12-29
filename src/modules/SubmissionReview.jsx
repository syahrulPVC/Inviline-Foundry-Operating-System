import { useMemo, useState } from 'react';
import { ArrowRight, ClipboardPenLine, FileDown, RefreshCw, Search } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { useAccess, useSession } from '../hooks/useAuth.js';
import { aiPathOf, listSubmissions, reviewSubmission } from '../services/submissionService.js';
import { labelOf, REVIEW_VIEWS, TIERS } from '../services/sketchDefs.js';
import { AiDownload, AsyncBody, DetectionReport, fieldCls, FilesCard, FlagList, ReviewHistory, StatusBadge, SubmissionRow, TierBadge, useSubmissionError } from '../components/submissions/shared.jsx';
import { SubmissionOptions } from '../components/submissions/SubmissionOptions.jsx';
import { useToast } from '../components/Toaster.jsx';
import { BADGE, Button, Card, cx, Empty, PageHeader } from '../components/ui.jsx';

const FILTERS = ['pending_approval', 'needs_revision', 'hold_internal', 'approved', 'all'];
const REVIEWABLE = ['pending_approval', 'needs_revision', 'hold_internal', 'approved'];

const matches = (s, filter, query) => {
  const q = query.trim().toLowerCase();
  return (filter === 'all' || s.status === filter) && (!q || [s.font_name, s.submission_code, s.category, ...(s.flags?.length ? s.flags : ['PASS'])].some((v) => String(v ?? '').toLowerCase().includes(q)));
};

/**
 * Review setoran: Antrean → Triage → Keputusan, lalu File AI untuk tim convert.
 *
 * Peran `convert` hanya mendapat File AI tanpa tahap review; server hanya mengirim setoran yang disetujui.
 * Tampilan & aksi identik untuk semua peran review (`reviewer`, `creative_director`, `admin`); tidak ada
 * cabang per peran atau per email. Yang menentukan boleh/tidaknya hanya `user_roles` milik sesi Supabase:
 * rute dijaga `canReview`, tiap aksi dicek ulang di submissionService dan di RLS `is_foundry_lead_or_admin()`.
 */
export default function SubmissionReview({ fontId: selectedId, view: routeView, navigate }) {
  const { t } = useI18n();
  const session = useSession();
  const { canReview } = useAccess();
  const state = useAsync(() => listSubmissions());
  const [query, setQuery] = useState('');
  // Tautan lama `#/review/<id>` membuka setoran itu di Triage.
  const view = !canReview ? 'files' : REVIEW_VIEWS.includes(routeView) ? routeView : selectedId ? 'triage' : 'queue';
  // Tim convert bekerja dari setoran yang disetujui; tahap review dari yang menunggu. Filternya diingat terpisah.
  const isFiles = view === 'files';
  const [filters, setFilters] = useState({ review: 'pending_approval', files: 'approved' });
  const filter = !canReview ? 'all' : filters[isFiles ? 'files' : 'review'];
  const setFilter = (f) => setFilters((x) => ({ ...x, [isFiles ? 'files' : 'review']: f }));
  const all = state.data ?? [];
  const rows = useMemo(() => (state.data ?? []).filter((s) => matches(s, filter, query)), [state.data, filter, query]);
  const current = all.find((s) => s.id === selectedId) ?? rows[0];
  const open = (id, next) => navigate('review', id, next);

  // Panel ikut filter & pencarian baru, supaya Opsi & keputusan tidak mengenai setoran yang sudah tidak ada di daftar.
  const narrow = (nextFilter, nextQuery) => {
    setFilter(nextFilter);
    setQuery(nextQuery);
    const selected = all.find((s) => s.id === selectedId);
    if (selected && !matches(selected, nextFilter, nextQuery)) open(null, view);
  };
  return (
    <div>
      <PageHeader
        index="18"
        title={t(canReview ? 'nav.review' : 'submissions.view_files')}
        subtitle={t(canReview ? 'submissions.review_subtitle' : 'submissions.ai_subtitle')}
        actions={
          <>
            {canReview && (
              <span className={cx('max-w-full truncate rounded px-2 py-1 font-mono text-[11px]', BADGE.outline)}>
                {t(`auth.foundry_role_${session.foundryRole}`)} · {session.email}
              </span>
            )}
            <Button size="sm" onClick={state.reload} disabled={state.loading}><RefreshCw className="size-3.5" aria-hidden="true" /> {t('submissions.refresh')}</Button>
          </>
        }
      />
      <div className="space-y-5 p-4 sm:p-8">
        <AsyncBody state={state} empty={<Empty icon={ClipboardPenLine} title={t(canReview ? 'submissions.queue_empty' : 'submissions.ai_none_yet')} />}>
          <div className="flex flex-wrap items-center gap-3">
            {canReview && (<>
            <nav aria-label={t('submissions.views')} className="flex gap-1 rounded-lg bg-field p-1 ring-1 ring-line">
              {REVIEW_VIEWS.map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-current={v === view ? 'page' : undefined}
                  onClick={() => open(v === 'queue' || v === 'files' || isFiles ? null : current?.id ?? null, v)}
                  className={cx('h-8 cursor-pointer rounded-md px-3 text-[13px] font-semibold', v === view ? 'bg-ink text-forge' : 'text-ink-3 hover:text-ink')}
                >
                  {t(`submissions.view_${v}`)}
                </button>
              ))}
            </nav>
            <select className={cx(fieldCls, 'cursor-pointer sm:w-56!')} value={filter} onChange={(e) => narrow(e.target.value, query)} aria-label={t('submissions.filter')}>
              {FILTERS.map((f) => (
                <option key={f} value={f}>
                  {f === 'all' ? t('common.all') : t(`submissions.status_${f}`)} ({f === 'all' ? all.length : all.filter((s) => s.status === f).length})
                </option>
              ))}
            </select>
            </>)}
            <label className="relative block w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-4" aria-hidden="true" />
              <input type="search" className={cx(fieldCls, 'pl-9!')} value={query} onChange={(e) => narrow(filter, e.target.value)} placeholder={t('submissions.search')} aria-label={t('submissions.search')} />
            </label>
          </div>
          {view === 'queue' ? (
            <QueueTable rows={rows} onOpen={open} />
          ) : isFiles ? (
            <AiFilesTable rows={rows} canReview={canReview} />
          ) : (
            <div className="grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
              {rows.length ? (
                <ul className="space-y-2">
                  {rows.map((s) => <SubmissionRow key={s.id} submission={s} active={s.id === current?.id} onSelect={() => open(s.id, view)} />)}
                </ul>
              ) : (
                <p className="text-[13px] text-ink-3">{t('submissions.queue_empty')}</p>
              )}
              {current && <ReviewPanel key={`${current.id}:${current.version_no}`} submission={current} view={view} onOpen={open} onChanged={state.reload} />}
            </div>
          )}
        </AsyncBody>
      </div>
    </div>
  );
}

function QueueTable({ rows, onOpen }) {
  const { t, fmtDateTime } = useI18n();
  if (!rows.length) return <Empty icon={ClipboardPenLine} title={t('submissions.queue_empty')} />;
  const th = 'px-4 py-2.5 font-medium whitespace-nowrap';
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-panel">
      <table className="w-full min-w-[960px] text-left text-[13px]">
        <caption className="sr-only">{t('submissions.view_queue')}</caption>
        <thead className="border-b border-line bg-panel-2 text-xs text-ink-3">
          <tr>
            <th className={th}>{t('submissions.col_font')}</th>
            <th className={th}>{t('submissions.target_tier')}</th>
            <th className={th}>{t('submissions.detected_tier')}</th>
            <th className={cx(th, 'text-right')}>{t('submissions.col_glyphs')}</th>
            <th className={th}>{t('submissions.col_flags')}</th>
            <th className={th}>{t('submissions.col_status')}</th>
            <th className={th}>{t('submissions.col_updated')}</th>
            <th className={cx(th, 'text-right')}>{t('submissions.col_actions')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">
          {rows.map((s) => (
            <tr key={s.id}>
              <td className="max-w-60 px-4 py-2.5">
                <p className="truncate font-semibold text-ink">{s.font_name}</p>
                <p className="truncate font-mono text-[11px] text-ink-3">{s.submission_code} · v{s.version_no} · {labelOf(s.category)}</p>
              </td>
              <td className="px-4 py-2.5"><TierBadge tier={s.target_tier} /></td>
              <td className="px-4 py-2.5"><TierBadge tier={s.detected_tier} /></td>
              <td className="px-4 py-2.5 text-right font-mono text-ink tabular-nums">{s.detected_glyph_count}</td>
              <td className="px-4 py-2.5"><FlagList flags={s.flags} /></td>
              <td className="px-4 py-2.5"><StatusBadge status={s.status} /></td>
              <td className="px-4 py-2.5 font-mono text-[11px] whitespace-nowrap text-ink-3">{fmtDateTime(s.updated_at)}</td>
              <td className="px-4 py-2.5">
                <span className="flex justify-end gap-2">
                  <Button size="sm" aria-label={t('submissions.open_triage', { name: s.font_name })} onClick={() => onOpen(s.id, 'triage')}>{t('submissions.do_triage')}</Button>
                  <Button size="sm" variant="primary" aria-label={t('submissions.open_decision', { name: s.font_name })} onClick={() => onOpen(s.id, 'decision')}>{t('submissions.do_decide')}</Button>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** File .ai setoran untuk tim convert: versi terakhir di depan, versi lama tetap bisa diambil. */
function AiFilesTable({ rows, canReview }) {
  const { t, fmtDateTime } = useI18n();
  if (!rows.length) return <Empty icon={FileDown} title={t('submissions.queue_empty')}>{canReview && t('submissions.ai_empty_hint')}</Empty>;
  return (
    <section aria-label={t('submissions.view_files')} className="space-y-3">
      {canReview && <p className="text-[13px] text-ink-3">{t('submissions.ai_hint')}</p>}
      <ul className="divide-y divide-line-soft rounded-xl border border-line bg-panel">
        {rows.map((s) => {
          const path = aiPathOf(s);
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 text-[13px]">
              <div className="min-w-0 flex-1 basis-64">
                <p className="flex items-center gap-2"><span className="truncate font-semibold text-ink">{s.font_name}</span> <StatusBadge status={s.status} /></p>
                <p className="truncate font-mono text-[11px] text-ink-3">{s.submission_code} · v{s.version_no} · {labelOf(s.category)} · {fmtDateTime(s.updated_at)}</p>
                {path && <p className="mt-0.5 truncate text-xs text-ink-3" title={path.split('/').pop()}>{path.split('/').pop()}</p>}
              </div>
              <span className="flex items-center gap-2 text-ink-3"><TierBadge tier={s.detector_report.override?.tier ?? s.detected_tier} /> {t('submissions.ai_glyphs', { n: s.detected_glyph_count })}</span>
              <span className="flex flex-wrap items-center gap-2">
                {Array.from({ length: s.version_no - 1 }, (_, i) => s.version_no - 1 - i).slice(0, 3).map((n) => <AiDownload key={n} submission={s} version={n} variant="ghost">v{n}</AiDownload>)}
                {path ? <AiDownload submission={s} variant="primary" /> : <span className="text-xs text-ink-3">{t('submissions.ai_none')}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Triage & Keputusan untuk satu setoran; catatan yang sedang ditulis bertahan saat berpindah tahap. */
function ReviewPanel({ submission: s, view, onOpen, onChanged }) {
  const { t } = useI18n();
  const toast = useToast();
  const errorText = useSubmissionError();
  const [notes, setNotes] = useState('');
  const [tier, setTier] = useState(s.detector_report.override?.tier ?? s.detected_tier ?? 'lite');
  const [busy, setBusy] = useState(false);
  const canAct = REVIEWABLE.includes(s.status);

  const decide = async (decision, overrideTier = tier) => {
    if (decision === 'request_revision' && !notes.trim()) {
      toast(t('submissions.notes_required'), 'error');
      return;
    }
    setBusy(true);
    try {
      await reviewSubmission(s, { decision, notes, overrideTier });
      toast(t('submissions.reviewed', { decision: t(`submissions.decision_${decision}`) }), 'success');
      setNotes('');
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
    onChanged();
  };

  const notesField = (
    <label className="block text-xs font-medium text-ink-2">
      {t('submissions.notes')}
      <textarea className={`${fieldCls} mt-1.5 min-h-20`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} disabled={busy} />
    </label>
  );
  const revisionButton = <Button disabled={busy || s.status === 'needs_revision'} onClick={() => decide('request_revision')}>{t('submissions.decision_request_revision')}</Button>;
  const holdButton = <Button disabled={busy || s.status === 'hold_internal'} onClick={() => decide('hold')}>{t('submissions.decision_hold')}</Button>;

  if (view === 'triage')
    return (
      <div className="min-w-0 space-y-6">
        <Card title={`${s.font_name} · v${s.version_no}`} actions={<span className="flex items-center gap-2"><StatusBadge status={s.status} /><SubmissionOptions submission={s} onChanged={onChanged} /></span>}>
          <DetectionReport report={s.detector_report} targetTier={s.target_tier} />
        </Card>
        <FilesCard submission={s} />
        <Card title={t('submissions.view_triage')}>
          <div className="space-y-4">
            {canAct ? notesField : <p className="text-[13px] text-ink-3">{t('submissions.not_reviewable')}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="accent" onClick={() => onOpen(s.id, 'decision')}>{t('submissions.to_decision')} <ArrowRight className="size-4" aria-hidden="true" /></Button>
              {canAct && revisionButton}
              {canAct && holdButton}
            </div>
          </div>
        </Card>
      </div>
    );

  return (
    <div className="min-w-0 space-y-6">
      <Card title={`${s.font_name} · v${s.version_no}`} actions={<span className="flex items-center gap-2"><StatusBadge status={s.status} /><SubmissionOptions submission={s} onChanged={onChanged} /></span>}>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-[13px] text-ink-3">
          <span className="flex items-center gap-2">{t('submissions.target_tier')} <TierBadge tier={s.target_tier} /></span>
          <span className="flex items-center gap-2">{t('submissions.detected_tier')} <TierBadge tier={s.detected_tier} /></span>
          {s.detector_report.override && <span className="flex items-center gap-2">{t('submissions.override_active')} <TierBadge tier={s.detector_report.override.tier} /></span>}
          <span>{t('submissions.valid_glyphs')} <span className="font-mono font-semibold text-ink tabular-nums">{s.detected_glyph_count}</span></span>
          <FlagList flags={s.flags} />
          <Button size="sm" variant="ghost" onClick={() => onOpen(s.id, 'triage')}>{t('submissions.view_result')}</Button>
          {aiPathOf(s) && <AiDownload submission={s} variant="ghost" />}
        </div>
      </Card>
      <Card title={t('submissions.decision_title')}>
        {canAct ? (
          <div className="space-y-4">
            {notesField}
            <div className="flex flex-wrap gap-2">
              <Button variant="accent" disabled={busy || s.status === 'approved'} onClick={() => decide('approve')}>{t('submissions.decision_approve')}</Button>
              {revisionButton}
              {holdButton}
              {s.status !== 'pending_approval' && <Button variant="ghost" disabled={busy} onClick={() => decide('reopen')}>{t('submissions.decision_reopen')}</Button>}
            </div>
            <div className="flex flex-wrap items-end gap-2 border-t border-line-soft pt-4">
              <label className="block w-44 text-xs font-medium text-ink-2">
                {t('submissions.override_label')}
                <select className={`${fieldCls} mt-1.5 cursor-pointer`} value={tier} onChange={(e) => setTier(e.target.value)} disabled={busy}>
                  {TIERS.map((x) => <option key={x} value={x}>{t(`guidelines.tier_${x}`)}</option>)}
                </select>
              </label>
              <Button disabled={busy} onClick={() => decide('override_tier')}>{t('submissions.decision_override_tier')}</Button>
              {s.detector_report.override && <Button variant="ghost" disabled={busy} onClick={() => decide('override_tier', null)}>{t('submissions.override_clear')}</Button>}
            </div>
            <p className="text-[12.5px] text-ink-3">{t('submissions.approved_next')}</p>
          </div>
        ) : (
          <p className="text-[13px] text-ink-3">{t('submissions.not_reviewable')}</p>
        )}
      </Card>
      <Card title={t('submissions.reviews_title')}>
        <ReviewHistory reviews={s.submission_reviews} onChanged={onChanged} />
      </Card>
    </div>
  );
}
