import { useState } from 'react';
import { ClipboardPenLine, Download, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { downloadSubmissionFile, listSubmissionFiles, listSubmissions, reviewSubmission } from '../services/submissionService.js';
import { TIERS } from '../services/sketchDefs.js';
import { AsyncBody, DetectionReport, fieldCls, ReviewHistory, StatusBadge, SubmissionRow, useSubmissionError } from '../components/submissions/shared.jsx';
import { useToast } from '../components/Toaster.jsx';
import { Button, Card, Empty, fmtBytes, PageHeader } from '../components/ui.jsx';

const FILTERS = ['pending_approval', 'needs_revision', 'hold_internal', 'approved', 'all'];
const REVIEWABLE = ['pending_approval', 'needs_revision', 'hold_internal', 'approved'];

/** Antrean review setoran — Lead (`reviewer`, `creative_director`) & `admin`. */
export default function SubmissionReview({ fontId: selectedId, navigate }) {
  const { t } = useI18n();
  const state = useAsync(() => listSubmissions());
  const [filter, setFilter] = useState('pending_approval');
  const all = state.data ?? [];
  const rows = filter === 'all' ? all : all.filter((s) => s.status === filter);
  const current = all.find((s) => s.id === selectedId) ?? rows[0];
  return (
    <div>
      <PageHeader
        index="18"
        title={t('nav.review')}
        subtitle={t('submissions.review_subtitle')}
        actions={<Button size="sm" onClick={state.reload} disabled={state.loading}><RefreshCw className="size-3.5" aria-hidden="true" /> {t('submissions.refresh')}</Button>}
      />
      <div className="p-4 sm:p-8">
        <AsyncBody state={state} empty={<Empty icon={ClipboardPenLine} title={t('submissions.queue_empty')} />}>
          <div className="grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
            <div className="space-y-3">
              <select className={`${fieldCls} cursor-pointer`} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t('submissions.filter')}>
                {FILTERS.map((f) => (
                  <option key={f} value={f}>
                    {f === 'all' ? t('common.all') : t(`submissions.status_${f}`)} ({f === 'all' ? all.length : all.filter((s) => s.status === f).length})
                  </option>
                ))}
              </select>
              {rows.length ? (
                <ul className="space-y-2">
                  {rows.map((s) => <SubmissionRow key={s.id} submission={s} active={s.id === current?.id} onSelect={() => navigate('review', s.id)} />)}
                </ul>
              ) : (
                <p className="text-[13px] text-ink-3">{t('submissions.queue_empty')}</p>
              )}
            </div>
            {current && <ReviewPanel key={`${current.id}:${current.version_no}`} submission={current} onChanged={state.reload} />}
          </div>
        </AsyncBody>
      </div>
    </div>
  );
}

function ReviewPanel({ submission: s, onChanged }) {
  const { t } = useI18n();
  const toast = useToast();
  const errorText = useSubmissionError();
  const files = useAsync(() => listSubmissionFiles(s));
  const [notes, setNotes] = useState('');
  const [tier, setTier] = useState(s.detector_report.override?.tier ?? s.detected_tier ?? 'lite');
  const [busy, setBusy] = useState(false);
  const canAct = REVIEWABLE.includes(s.status);

  const decide = async (decision) => {
    if (decision === 'request_revision' && !notes.trim()) {
      toast(t('submissions.notes_required'), 'error');
      return;
    }
    setBusy(true);
    try {
      await reviewSubmission(s, { decision, notes, overrideTier: tier });
      toast(t('submissions.reviewed', { decision: t(`submissions.decision_${decision}`) }), 'success');
      setNotes('');
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
    onChanged();
  };

  return (
    <div className="min-w-0 space-y-6">
      <Card title={`${s.font_name} · v${s.version_no}`} actions={<StatusBadge status={s.status} />}>
        <DetectionReport report={s.detector_report} targetTier={s.target_tier} />
      </Card>
      <Card title={t('submissions.decision_title')}>
        {canAct ? (
          <div className="space-y-4">
            <label className="block text-xs font-medium text-ink-2">
              {t('submissions.notes')}
              <textarea className={`${fieldCls} mt-1.5 min-h-20`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} disabled={busy} />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button variant="accent" disabled={busy || s.status === 'approved'} onClick={() => decide('approve')}>{t('submissions.decision_approve')}</Button>
              <Button disabled={busy || s.status === 'needs_revision'} onClick={() => decide('request_revision')}>{t('submissions.decision_request_revision')}</Button>
              <Button disabled={busy || s.status === 'hold_internal'} onClick={() => decide('hold')}>{t('submissions.decision_hold')}</Button>
            </div>
            <div className="flex flex-wrap items-end gap-2 border-t border-line-soft pt-4">
              <label className="block w-44 text-xs font-medium text-ink-2">
                {t('submissions.override_label')}
                <select className={`${fieldCls} mt-1.5 cursor-pointer`} value={tier} onChange={(e) => setTier(e.target.value)} disabled={busy}>
                  {TIERS.map((x) => <option key={x} value={x}>{t(`guidelines.tier_${x}`)}</option>)}
                </select>
              </label>
              <Button disabled={busy} onClick={() => decide('override_tier')}>{t('submissions.decision_override_tier')}</Button>
            </div>
            <p className="text-[12.5px] text-ink-3">{t('submissions.approved_next')}</p>
          </div>
        ) : (
          <p className="text-[13px] text-ink-3">{t('submissions.not_reviewable')}</p>
        )}
      </Card>
      <Card title={t('submissions.files_title')}>
        <AsyncBody state={files} empty={<p className="text-[13px] text-ink-3">{t('submissions.files_empty')}</p>}>
          <ul className="max-h-72 divide-y divide-line-soft overflow-y-auto">
            {(files.data ?? []).map((f) => (
              <li key={f.path} className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
                <span className="min-w-0 truncate text-ink">{f.name}</span>
                <span className="flex shrink-0 items-center gap-2 font-mono text-[11px] text-ink-4">
                  {fmtBytes(f.size)}
                  <Button size="sm" variant="ghost" aria-label={t('submissions.download', { name: f.name })} onClick={() => downloadSubmissionFile(f.path).catch((e) => toast(errorText(e), 'error'))}>
                    <Download className="size-3.5" aria-hidden="true" />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </AsyncBody>
      </Card>
      <Card title={t('submissions.reviews_title')}>
        <ReviewHistory reviews={s.submission_reviews} />
      </Card>
    </div>
  );
}
