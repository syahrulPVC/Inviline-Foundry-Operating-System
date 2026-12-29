import { useState } from 'react';
import { ChevronDown, CircleCheck, Download, Loader2, RefreshCw, ShieldAlert, TriangleAlert } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { useSession } from '../../hooks/useAuth.js';
import { downloadAi, downloadSubmissionFile, listSubmissionFiles, updateReviewNotes } from '../../services/submissionService.js';
import { confusedEth } from '../../services/glyphGuide.js';
import { labelOf, SUBMISSION_ERRORS } from '../../services/sketchDefs.js';
import { useToast } from '../Toaster.jsx';
import FoundryChecks from './FoundryChecks.jsx';
import RequiredSets from './RequiredSets.jsx';
import { BADGE, Button, Card, cx, Empty, fmtBytes } from '../ui.jsx';

export const fieldCls =
  'w-full min-w-0 rounded-lg border border-line-control bg-field px-3 py-2 text-sm text-ink placeholder:text-ink-4';

const STATUS_CLS = {
  draft: BADGE.muted,
  pending_approval: BADGE.outline,
  needs_revision: BADGE.dashed,
  approved: BADGE.solid,
  promoted: BADGE.solid,
  hold_internal: BADGE.frame,
};
/** PASS = isi putih · BELOW_MIN = garis putus · TIER_UPGRADE_BLOCKED_MISSING_SET = bingkai tebal. */
const FLAG_META = {
  PASS: { cls: BADGE.solid, icon: CircleCheck },
  BELOW_MIN: { cls: BADGE.dashed, icon: TriangleAlert },
  TIER_UPGRADE_BLOCKED_MISSING_SET: { cls: BADGE.frame, icon: ShieldAlert },
};
const pill = 'inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] whitespace-nowrap';

export function StatusBadge({ status }) {
  const { t } = useI18n();
  return <span className={cx(pill, STATUS_CLS[status] ?? STATUS_CLS.draft)}>{t(`submissions.status_${status}`)}</span>;
}

export function TierBadge({ tier }) {
  const { t } = useI18n();
  return <span className={cx(pill, tier ? BADGE.outline : BADGE.muted)}>{tier ? t(`guidelines.tier_${tier}`) : t('submissions.no_tier')}</span>;
}

function FlagBadge({ flag }) {
  const { t } = useI18n();
  const { cls, icon: Icon } = FLAG_META[flag] ?? FLAG_META.BELOW_MIN;
  return (
    <span title={t(`submissions.flag_${flag}`)} className={cx('inline-flex max-w-full items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10.5px] leading-tight', cls)}>
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{flag}</span>
    </span>
  );
}

/** Flag Sketch Detector; tanpa flag = PASS (hasil mesin, bukan keputusan review). */
export function FlagList({ flags }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {(flags?.length ? flags : ['PASS']).map((f) => <FlagBadge key={f} flag={f} />)}
    </span>
  );
}

export function useSubmissionError() {
  const { t } = useI18n();
  return (e) => t(`submissions.err_${SUBMISSION_ERRORS.includes(e?.code) ? e.code : 'UNKNOWN'}`, e?.params);
}

/** Status muat / gagal / kosong; `children` dirender hanya bila ada data. */
export function AsyncBody({ state, empty, children }) {
  const { t } = useI18n();
  const errorText = useSubmissionError();
  const { data, error, loading, reload } = state;
  if (error)
    return (
      <Empty icon={TriangleAlert} title={errorText(error)} action={<Button size="sm" onClick={reload} disabled={loading}><RefreshCw className="size-3.5" aria-hidden="true" /> {t('submissions.retry')}</Button>} />
    );
  if (!data)
    return (
      <p role="status" className="flex items-center gap-2 py-8 text-sm text-ink-3">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t('submissions.loading')}
      </p>
    );
  return data.length ? children : empty;
}

/** Ringkasan deteksi — dipakai sebelum kirim, di Hasil Deteksi, dan di panel review. */
export function DetectionReport({ report, targetTier }) {
  const { t } = useI18n();
  const facts = [
    [t('submissions.target_tier'), <TierBadge key="t" tier={targetTier} />],
    [t('submissions.detected_tier'), <TierBadge key="d" tier={report.detected_tier} />],
    [t('submissions.valid_glyphs'), report.glyphs],
    report.boxes ? [t('submissions.empty_boxes'), t('submissions.empty_boxes_of', report.boxes)] : [t('submissions.empty_artboards'), report.empty],
  ];
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {facts.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-field px-3 py-2 ring-1 ring-line">
            <dt className="text-[11px] text-ink-3">{label}</dt>
            <dd className="mt-1 font-display text-lg font-semibold text-ink tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {report.override && <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">{t('submissions.override_active')} <TierBadge tier={report.override.tier} /></p>}
      {report.flags.map((f) => (
        <p key={f} className="space-y-1.5 rounded-lg bg-field px-3 py-2.5 text-[13px] text-ink-2 ring-1 ring-line">
          <FlagBadge flag={f} />
          <span className="block">
            {f === 'BELOW_MIN'
              ? t('submissions.flag_detail_BELOW_MIN', { count: report.glyphs, min: report.min_lite })
              : t('submissions.flag_detail_TIER_UPGRADE_BLOCKED_MISSING_SET', { tier: t(`guidelines.tier_${report.blocked.tier}`), sets: report.blocked.sets.map(labelOf).join(', ') })}
          </span>
        </p>
      ))}
      {report.next && (
        <p className="rounded-lg bg-field px-3 py-2.5 text-[13px] text-ink ring-1 ring-line">
          {t('submissions.next_short', { count: report.next.short, tier: t(`guidelines.tier_${report.next.tier}`) })}
          {report.next.sets.length > 0 && ` ${t('submissions.next_sets', { sets: report.next.sets.map(labelOf).join(', ') })}`}
        </p>
      )}
      <RequiredSets report={report} />
      {report.foundry && <FoundryChecks files={[{ foundry: report.foundry }]} charset={!report.sets.some((s) => s.id === 'myfonts_minimum')} />}
      {confusedEth(report) && <p className="text-[13px] text-amber-200">{t('submissions.hint_eth')}</p>}
      {report.boxes?.empty > 0 && (
        <div className="rounded-lg bg-field px-3 py-2.5 text-[13px] ring-1 ring-line">
          <p className="font-semibold text-ink">{t('submissions.boxes_title', { count: report.boxes.empty })}</p>
          <p className="mt-0.5 text-ink-2">{t('submissions.boxes_hint')}</p>
          <ul className="mt-2 space-y-1.5">
            {report.boxes.sections.filter((s) => s.empty > 0).map((s, i) => (
              <li key={i} className="text-ink">
                {s.label || t('submissions.sheet_unlabeled')} <span className="font-mono text-ink-2 tabular-nums">{t('submissions.empty_boxes_of', s)}</span>
                {s.names.length > 0 && <span className="block font-mono leading-6 break-words text-ink-2">{s.names.map((n, j) => <span key={j} className="mr-2 inline-block">{n}</span>)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {report.boxes?.skipped > 0 && <p className="text-[13px] text-ink-3">{t('submissions.boxes_skipped', { count: report.boxes.skipped })}</p>}
      {report.boxes?.typed > 0 && <p className="text-[13px] text-amber-200">{t('submissions.boxes_typed', { count: report.boxes.typed })}</p>}
      {report.ai_failed && <p className="text-[13px] text-ink-3">{t('submissions.note_ai_failed')}</p>}
      {report.cut > 0 && <p className="text-[13px] text-amber-200">{t('submissions.sheet_cut', { count: report.cut })}</p>}
      {report.sections?.length > 0 && (
        <details className="group rounded-lg bg-field px-3 py-2.5 text-[13px] ring-1 ring-line">
          <summary className="flex cursor-pointer items-center justify-between gap-3 font-semibold text-ink">
            {t('submissions.sheet_summary', { count: report.glyphs })}
            <ChevronDown className="size-4 shrink-0 text-ink-3 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="mt-2 space-y-2">
            <p className="text-ink-2">{t(report.auto_named > 0 ? 'submissions.sheet_read' : 'submissions.sheet_found')}</p>
            {report.sections.map((s, i) => (
              <div key={i}>
                <p className="text-[11px] leading-5 text-ink-3">{s.label || t('submissions.sheet_unlabeled')} <span className="font-mono text-ink tabular-nums">{s.count}</span></p>
                {s.read && (
                  <p className="font-mono leading-6 break-words text-ink">
                    {s.read.map((c, j) => <span key={j} className={cx('mr-2 inline-block', !c && 'text-amber-300')} title={c ? undefined : t('submissions.sheet_unread')}>{c || '□'}</span>)}
                  </p>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
      {!report.sections?.length && report.glyphs > 0 && report.recognized === 0 && <p className="text-[13px] text-amber-200">{t('submissions.note_no_names')}</p>}
      {report.unreadable.length > 0 && <p className="text-[13px] break-words text-amber-200">{t('submissions.note_unreadable', { names: report.unreadable.slice(0, 10).join(', '), count: report.unreadable.length })}</p>}
    </div>
  );
}

/** Tombol unduh .ai satu versi (bawaan: versi terakhir). */
export function AiDownload({ submission: s, version = s.version_no, children, ...rest }) {
  const { t } = useI18n();
  const toast = useToast();
  const errorText = useSubmissionError();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await downloadAi(s, version);
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
  };
  const Icon = busy ? Loader2 : Download;
  return (
    <Button size="sm" disabled={busy} aria-label={t('submissions.ai_download_label', { name: s.font_name, n: version })} onClick={run} {...rest}>
      <Icon className={cx('size-3.5', busy && 'animate-spin')} aria-hidden="true" /> {children ?? t('submissions.ai_download')}
    </Button>
  );
}

/** File versi terakhir, bisa diunduh satu per satu. */
export function FilesCard({ submission }) {
  const { t } = useI18n();
  const toast = useToast();
  const errorText = useSubmissionError();
  const files = useAsync(() => listSubmissionFiles(submission));
  return (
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
  );
}

/** `onChanged` diisi di panel review: penulis catatan bisa mengoreksinya. Keputusannya sendiri tidak berubah. */
export function ReviewHistory({ reviews, onChanged }) {
  const { t } = useI18n();
  if (!reviews.length) return <p className="text-[13px] text-ink-3">{t('submissions.no_reviews')}</p>;
  return (
    <ul className="space-y-2">
      {reviews.map((r) => <ReviewItem key={r.id} review={r} onChanged={onChanged} />)}
    </ul>
  );
}

function ReviewItem({ review: r, onChanged }) {
  const { t, fmtDateTime } = useI18n();
  const toast = useToast();
  const errorText = useSubmissionError();
  const session = useSession();
  const [draft, setDraft] = useState(null); // null = tidak sedang diedit
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await updateReviewNotes(r, draft);
      setDraft(null);
      onChanged();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
  };
  return (
    <li className="rounded-lg bg-field px-3 py-2 text-[13px] ring-1 ring-line">
      <div className="flex flex-wrap items-center gap-2 text-ink">
        <span className="font-medium">{t(r.decision === 'override_tier' && !r.override_tier ? 'submissions.override_clear' : `submissions.decision_${r.decision}`)}</span>
        {r.override_tier && <TierBadge tier={r.override_tier} />}
        <span className="text-[11px] text-ink-4">{fmtDateTime(r.created_at)}</span>
        {onChanged && draft === null && r.reviewer_id === session?.userId && (
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setDraft(r.notes ?? '')}>{t('submissions.edit_notes')}</Button>
        )}
      </div>
      {draft === null ? (
        r.notes && <p className="mt-1 break-words whitespace-pre-line text-ink-2">{r.notes}</p>
      ) : (
        <div className="mt-2 space-y-2">
          <textarea className={`${fieldCls} min-h-20`} aria-label={t('submissions.edit_notes')} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={4000} disabled={busy} />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
            <Button size="sm" variant="accent" disabled={busy || (r.decision === 'request_revision' && !draft.trim())} onClick={save}>{t('common.save')}</Button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Baris daftar setoran yang bisa dipilih. */
export function SubmissionRow({ submission: s, active, onSelect }) {
  const { fmtDateTime } = useI18n();
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={active}
        className={cx('w-full cursor-pointer space-y-1.5 rounded-lg px-3 py-2.5 text-left ring-1 transition-colors duration-180', active ? 'bg-steel-2 ring-line-bright' : 'bg-field ring-line hover:bg-panel-2')}
      >
        <span className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-sm font-semibold text-ink">{s.font_name}</span>
          <StatusBadge status={s.status} />
        </span>
        <span className="block font-mono text-[11px] text-ink-3">{s.submission_code} · v{s.version_no} · {labelOf(s.category)} · {fmtDateTime(s.updated_at)}</span>
        <FlagList flags={s.flags} />
      </button>
    </li>
  );
}
