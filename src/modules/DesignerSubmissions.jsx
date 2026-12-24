import { useRef, useState } from 'react';
import { FileUp, Loader2, ScanLine, Upload } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { listGuidelines, listSubmissions, submitSketch } from '../services/submissionService.js';
import { labelOf } from '../services/sketchDefs.js';
import { AsyncBody, DetectionReport, fieldCls, FlagList, StatusBadge, useSubmissionError } from '../components/submissions/shared.jsx';
import { SketchFields, useSketchDetection } from '../components/submissions/SketchPicker.jsx';
import { SubmissionOptions } from '../components/submissions/SubmissionOptions.jsx';
import { useToast } from '../components/Toaster.jsx';
import { Button, Card, Empty, PageHeader } from '../components/ui.jsx';

/** Setoran Saya — upload sketch, jalankan Sketch Detector, kirim ke antrean approval. */
export default function DesignerSubmissions({ navigate }) {
  const { t } = useI18n();
  const mine = useAsync(() => listSubmissions({ mine: true }));
  const rules = useAsync(listGuidelines);
  const [revising, setRevising] = useState(null);
  const [formKey, setFormKey] = useState(0);
  const formRef = useRef(null);

  const openForm = (submission) => {
    setRevising(submission);
    setFormKey((k) => k + 1);
    formRef.current?.scrollIntoView({ block: 'start' });
  };

  return (
    <div>
      <PageHeader index="16" title={t('nav.submissions')} subtitle={t('submissions.subtitle')} />
      <div className="grid items-start gap-6 p-4 sm:p-8 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div ref={formRef}>
          <Card icon={Upload} title={revising ? t('submissions.form_revision', { name: revising.font_name, n: revising.version_no + 1 }) : t('submissions.form_new')} actions={revising && <Button size="sm" variant="ghost" onClick={() => openForm(null)}>{t('common.cancel')}</Button>}>
            <AsyncBody state={rules} empty={<Empty title={t('guidelines.empty')} />}>
              <SubmissionForm
                key={formKey}
                rules={rules.data}
                previous={revising}
                onDone={(row) => {
                  mine.reload();
                  navigate('detections', row.id);
                }}
              />
            </AsyncBody>
          </Card>
        </div>
        <Card icon={FileUp} title={t('submissions.list_title')}>
          <AsyncBody state={mine} empty={<Empty icon={FileUp} title={t('submissions.empty')}>{t('submissions.empty_hint')}</Empty>}>
            <ul className="space-y-3">
              {(mine.data ?? []).map((s) => (
                <li key={s.id} className="space-y-2 rounded-lg bg-field p-3 ring-1 ring-line">
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-sm font-semibold text-ink">{s.font_name}</p>
                    <StatusBadge status={s.status} />
                  </div>
                  <p className="font-mono text-[11px] text-ink-3">{s.submission_code} · v{s.version_no} · {labelOf(s.category)}</p>
                  <FlagList flags={s.flags} />
                  {s.status === 'needs_revision' && s.submission_reviews[0]?.notes && <p className="text-[13px] break-words whitespace-pre-line text-ink-2">{s.submission_reviews[0].notes}</p>}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => navigate('detections', s.id)}><ScanLine className="size-3.5" aria-hidden="true" /> {t('submissions.view_result')}</Button>
                    <SubmissionOptions
                      submission={s}
                      onChanged={mine.reload}
                      onDeleted={() => {
                        if (revising?.id === s.id) openForm(null);
                        mine.reload();
                      }}
                      onNewVersion={() => openForm(s)}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </AsyncBody>
        </Card>
      </div>
    </div>
  );
}

function SubmissionForm({ rules, previous, onDone }) {
  const { t } = useI18n();
  const toast = useToast();
  const errorText = useSubmissionError();
  const sketch = useSketchDetection(rules, previous);
  const { category, tier, result } = sketch;
  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(previous?.font_name ?? '');
  const [failed, setFailed] = useState(null); // { error, result } — hilang begitu file/hasil berganti
  const [upload, setUpload] = useState(null); // { done, total }
  const busy = upload ?? sketch.progress;
  const error = sketch.error ?? (failed?.result === result ? failed?.error : null);

  const submit = async (e) => {
    e.preventDefault();
    if (!result || busy || !name.trim()) return;
    setFailed(null);
    setUpload({ done: 0, total: 0 });
    try {
      const row = await submitSketch({
        id,
        previous,
        meta: { font_name: name.trim(), category, target_tier: tier },
        ...result,
        onProgress: (done, total) => setUpload({ done, total }),
      });
      toast(t('submissions.sent', { code: row.submission_code }), 'success');
      onDone(row);
    } catch (err) {
      setFailed({ error: err, result });
      setUpload(null);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block text-xs font-medium text-ink-2">
        {t('submissions.font_name')}
        <input className={`${fieldCls} mt-1.5`} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required disabled={!!busy} />
      </label>
      <SketchFields sketch={sketch} disabled={!!busy} />
      {busy && (
        <p role="status" className="flex items-center gap-2 text-sm text-ink-2 tabular-nums">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {t(upload ? 'submissions.uploading' : busy.phase === 'ai' ? 'submissions.detecting_ai' : 'submissions.detecting', { done: busy.done, total: busy.total || '…' })}
        </p>
      )}
      {error && <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-[13px] text-rose-200 ring-1 ring-rose-500/30">{errorText(error)}</p>}
      {result && <DetectionReport report={result.report} targetTier={tier} />}
      <Button type="submit" variant="accent" disabled={!result || !!busy || !name.trim()}>
        <Upload className="size-4" aria-hidden="true" /> {t('submissions.submit')}
      </Button>
    </form>
  );
}
