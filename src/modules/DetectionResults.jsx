import { ScanLine } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { listSubmissions } from '../services/submissionService.js';
import { SubmissionOptions } from '../components/submissions/SubmissionOptions.jsx';
import { AsyncBody, DetectionReport, FilesCard, ReviewHistory, StatusBadge, SubmissionRow } from '../components/submissions/shared.jsx';
import { Button, Card, Empty, PageHeader } from '../components/ui.jsx';

/** Hasil Deteksi — snapshot Sketch Detector & catatan review tiap setoran milik designer. */
export default function DetectionResults({ fontId: selectedId, navigate }) {
  const { t } = useI18n();
  const state = useAsync(() => listSubmissions({ mine: true }));
  const rows = state.data ?? [];
  const current = rows.find((s) => s.id === selectedId) ?? rows[0];
  return (
    <div>
      <PageHeader index="17" title={t('nav.detections')} subtitle={t('submissions.detections_subtitle')} />
      <div className="p-4 sm:p-8">
        <AsyncBody state={state} empty={<Empty icon={ScanLine} title={t('submissions.empty')} action={<Button size="sm" onClick={() => navigate('submissions')}>{t('nav.submissions')}</Button>} />}>
          {current && (
            <div className="grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
              <ul className="space-y-2">
                {rows.map((s) => <SubmissionRow key={s.id} submission={s} active={s.id === current.id} onSelect={() => navigate('detections', s.id)} />)}
              </ul>
              <div className="min-w-0 space-y-6">
                <Card title={`${current.font_name} · v${current.version_no}`} actions={<span className="flex items-center gap-2"><StatusBadge status={current.status} /><SubmissionOptions key={current.id} submission={current} onChanged={state.reload} /></span>}>
                  <DetectionReport report={current.detector_report} targetTier={current.target_tier} />
                  {current.status === 'approved' && <p className="mt-4 text-[13px] text-ink-2">{t('submissions.approved_next')}</p>}
                </Card>
                <FilesCard key={`${current.id}:${current.version_no}`} submission={current} />
                <Card title={t('submissions.reviews_title')}>
                  <ReviewHistory reviews={current.submission_reviews} />
                </Card>
              </div>
            </div>
          )}
        </AsyncBody>
      </div>
    </div>
  );
}
