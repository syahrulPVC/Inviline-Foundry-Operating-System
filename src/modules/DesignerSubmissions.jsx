import { useRef, useState } from 'react';
import { FileUp, Loader2, ScanLine, Upload } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { listGuidelines, listSubmissions, submitSketch } from '../services/submissionService.js';
import { detectSketch } from '../services/sketchDetector.js';
import { labelOf, TIERS } from '../services/sketchDefs.js';
import { AsyncBody, DetectionReport, fieldCls, FlagList, StatusBadge, useSubmissionError } from '../components/submissions/shared.jsx';
import { useToast } from '../components/Toaster.jsx';
import { Button, Card, Empty, PageHeader } from '../components/ui.jsx';

const ACCEPT = '.ai,.svg,.png,.txt';
const EDITABLE = ['draft', 'needs_revision', 'pending_approval'];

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
                    {EDITABLE.includes(s.status) && <Button size="sm" onClick={() => openForm(s)}><Upload className="size-3.5" aria-hidden="true" /> {t('submissions.new_version')}</Button>}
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
  const categories = [...new Set(rules.map((r) => r.category))];
  const defaultTier = (c) => rules.find((r) => r.category === c && r.is_default_target)?.tier ?? 'standard';
  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(previous?.font_name ?? '');
  const [category, setCategory] = useState(previous?.category ?? categories[0]);
  const [tier, setTier] = useState(previous?.target_tier ?? defaultTier(categories[0]));
  const [picked, setPicked] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // { kind: 'detect' | 'upload', done, total }

  const detect = async (files, nextCategory = category, nextTier = tier) => {
    setResult(null);
    setError(null);
    if (!files.length) return;
    setBusy({ kind: 'detect', done: 0, total: 0 });
    try {
      setResult(await detectSketch(files, { rules, category: nextCategory, targetTier: nextTier, onProgress: (done, total) => setBusy({ kind: 'detect', done, total }) }));
    } catch (e) {
      setError(e);
    }
    setBusy(null);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!result || busy || !name.trim()) return;
    setError(null);
    setBusy({ kind: 'upload', done: 0, total: 0 });
    try {
      const row = await submitSketch({
        id,
        previous,
        meta: { font_name: name.trim(), category, target_tier: tier },
        ...result,
        onProgress: (done, total) => setBusy({ kind: 'upload', done, total }),
      });
      toast(t('submissions.sent', { code: row.submission_code }), 'success');
      onDone(row);
    } catch (err) {
      setError(err);
      setBusy(null);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block text-xs font-medium text-ink-2">
        {t('submissions.font_name')}
        <input className={`${fieldCls} mt-1.5`} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required disabled={!!busy} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-xs font-medium text-ink-2">
          {t('guidelines.category')}
          <select
            className={`${fieldCls} mt-1.5 cursor-pointer`}
            value={category}
            disabled={!!busy}
            onChange={(e) => {
              const next = e.target.value;
              const nextTier = defaultTier(next);
              setCategory(next);
              setTier(nextTier);
              detect(picked, next, nextTier);
            }}
          >
            {categories.map((c) => <option key={c} value={c}>{labelOf(c)}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-ink-2">
          {t('submissions.target_tier')}
          <select
            className={`${fieldCls} mt-1.5 cursor-pointer`}
            value={tier}
            disabled={!!busy}
            onChange={(e) => {
              setTier(e.target.value);
              detect(picked, category, e.target.value);
            }}
          >
            {TIERS.map((x) => <option key={x} value={x}>{t(`guidelines.tier_${x}`)}</option>)}
          </select>
        </label>
      </div>
      <label className="block text-xs font-medium text-ink-2">
        {t('submissions.files')}
        <input
          type="file"
          multiple
          accept={ACCEPT}
          disabled={!!busy}
          onChange={(e) => {
            const files = [...e.target.files];
            setPicked(files);
            detect(files);
          }}
          className={`${fieldCls} mt-1.5 cursor-pointer file:mr-3 file:rounded-md file:border-0 file:bg-steel file:px-2.5 file:py-1 file:text-xs file:text-ink`}
        />
      </label>
      <div className="space-y-1 text-[12.5px] leading-relaxed text-ink-3">
        <p>{t('submissions.files_hint')}</p>
        <p>{t('submissions.names_hint')}</p>
      </div>
      {busy && (
        <p role="status" className="flex items-center gap-2 text-sm text-ink-2 tabular-nums">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {t(busy.kind === 'detect' ? 'submissions.detecting' : 'submissions.uploading', { done: busy.done, total: busy.total || '…' })}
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
