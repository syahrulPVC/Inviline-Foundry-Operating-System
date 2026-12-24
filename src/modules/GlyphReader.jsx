import { Loader2, ScanText } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { listGuidelines } from '../services/submissionService.js';
import { AsyncBody, DetectionReport, useSubmissionError } from '../components/submissions/shared.jsx';
import { SketchFields, useSketchDetection } from '../components/submissions/SketchPicker.jsx';
import FoundryChecks from '../components/submissions/FoundryChecks.jsx';
import { Card, Empty, PageHeader } from '../components/ui.jsx';

/** Pembaca Glyph — Sketch Detector untuk semua peran. File dibaca di browser & tidak disimpan; potongan glyph yang belum pasti dibaca Claude. */
export default function GlyphReader() {
  const { t } = useI18n();
  const rules = useAsync(listGuidelines);
  return (
    <div>
      <PageHeader index="19" title={t('nav.reader')} subtitle={t('reader.subtitle')} />
      <div className="max-w-5xl p-4 sm:p-8">
        <Card icon={ScanText} title={t('reader.title')}>
          <AsyncBody state={rules} empty={<Empty title={t('guidelines.empty')} />}>
            <ReaderForm rules={rules.data ?? []} />
          </AsyncBody>
        </Card>
      </div>
    </div>
  );
}

function ReaderForm({ rules }) {
  const { t } = useI18n();
  const errorText = useSubmissionError();
  const sketch = useSketchDetection(rules, undefined, { withFonts: true });
  const { progress, error, result, fonts, tier } = sketch;
  return (
    <div className="space-y-4">
      <SketchFields sketch={sketch} disabled={!!progress} />
      {progress && (
        <p role="status" className="flex items-center gap-2 text-sm text-ink-2 tabular-nums">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {t(progress.phase === 'ai' ? 'submissions.detecting_ai' : 'submissions.detecting', { done: progress.done, total: progress.total || '…' })}
        </p>
      )}
      {error && <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-[13px] text-rose-200 ring-1 ring-rose-500/30">{errorText(error)}</p>}
      {fonts.length > 0 && <FoundryChecks files={fonts} />}
      {result && <DetectionReport report={result.report} targetTier={tier} />}
    </div>
  );
}
