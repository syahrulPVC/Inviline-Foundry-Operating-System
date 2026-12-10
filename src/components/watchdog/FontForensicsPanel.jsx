import { useEffect, useRef, useState } from 'react';
import { FileSearch, FileType, Loader2, RotateCcw, Save, ListOrdered, Lock } from 'lucide-react';
import { Card, Button, Empty, QcBadge, fmtBytes } from '../ui.jsx';
import { useToast } from '../Toaster.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { xrayBuffer } from '../../services/xrayClient.js';
import { uploadAndXray, ACCEPTED_EXT } from '../../services/fontPipeline.js';
import { analyzeFontAgainstCatalog, registerExternalFace, releaseExternalFace, verdictOf } from '../../services/fontWatchdog.js';
import { VerdictBadge, ScoreBar, SubScore, Dropzone, ReasonList, SourceBadge, KV } from './shared.jsx';

const SAMPLE = 'AaBbGgRr Qy 0123';
const pctOfUpm = (v, upm) => (v == null || !upm ? null : `${((v / upm) * 100).toFixed(1)}%`);
const em = (v) => (v == null ? '—' : v.toFixed(3));

function Link({ href }) {
  if (!href) return null;
  const safe = /^https?:\/\//i.test(href);
  return safe ? (
    <a href={href} target="_blank" rel="noreferrer noopener" className="break-all text-sky-300 underline decoration-sky-500/40 hover:text-sky-200">
      {href}
    </a>
  ) : (
    <span className="break-all">{href}</span>
  );
}

function Forensics({ report, subject }) {
  const { t, fmtDate } = useI18n();
  const { summary } = report;
  const md = summary.metadata;
  const mx = summary.metrics;
  const gsub = summary.features.list.filter((f) => f.tables.includes('GSUB'));
  const gpos = summary.features.list.filter((f) => f.tables.some((x) => x.startsWith('GPOS') || x.startsWith('kern')));
  const chips = (list) =>
    list.length ? (
      <div className="flex flex-wrap gap-1">
        {list.map((f) => (
          <span key={f.tag} title={f.label} className="rounded bg-steel px-1.5 py-0.5 font-mono text-[10px] text-ink-2 ring-1 ring-inset ring-line-strong">
            {f.tag}
          </span>
        ))}
      </div>
    ) : null;
  return (
    <Card title={t('watchdog.fa_forensics')} icon={FileType} actions={<QcBadge status={summary.status} />}>
      <dl>
        <KV label={t('watchdog.md_family')}>{md.family}</KV>
        <KV label={t('watchdog.md_subfamily')}>{md.subfamily}</KV>
        <KV label={t('watchdog.md_full_name')}>{md.full_name}</KV>
        <KV label={t('watchdog.md_postscript')} mono>
          {md.postscript_name}
        </KV>
        <KV label={t('watchdog.md_version')} mono>
          {md.version}
        </KV>
        <KV label={t('watchdog.md_designer')}>
          {md.designer || md.designer_url ? (
            <>
              {md.designer} {md.designer_url && <Link href={md.designer_url} />}
            </>
          ) : null}
        </KV>
        <KV label={t('watchdog.md_manufacturer')}>
          {md.manufacturer || md.manufacturer_url || md.vendor_id ? (
            <>
              {md.manufacturer} {md.vendor_id && <span className="font-mono text-ink-4">[{md.vendor_id}]</span>} {md.manufacturer_url && <Link href={md.manufacturer_url} />}
            </>
          ) : null}
        </KV>
        <KV label={t('watchdog.md_copyright')}>{md.copyright}</KV>
        <KV label={t('watchdog.md_trademark')}>{md.trademark}</KV>
        <KV label={t('watchdog.md_license')}>{md.license ? <span className="block max-h-28 overflow-y-auto whitespace-pre-line pr-1">{md.license}</span> : null}</KV>
        <KV label={t('watchdog.md_license_url')}>{md.license_url ? <Link href={md.license_url} /> : null}</KV>
        <KV label={t('watchdog.md_fstype')}>{md.fs_type_flags?.length ? md.fs_type_flags.map((f) => t(`fstype.${f}`)).join(' · ') : null}</KV>
        <KV label={t('watchdog.md_dates')}>
          {md.created || md.modified ? `${fmtDate(md.created)} → ${fmtDate(md.modified)}` : null}
        </KV>
        <KV label={t('watchdog.md_file')} mono>
          {summary.file.name} · {summary.file.format} · {fmtBytes(summary.file.size)}
        </KV>
        <KV label={t('watchdog.md_outline')} mono>
          {md.outline_format} · UPM {md.upm} · {t('watchdog.md_glyph_count', { n: md.glyph_count })}
        </KV>
        <KV label="GSUB">{chips(gsub)}</KV>
        <KV label="GPOS">{chips(gpos)}</KV>
        <KV label={t('watchdog.md_scripts')} mono>
          {summary.features.scripts.join(' ') || null}
        </KV>
      </dl>
      <p className="mt-4 mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-ink-4">{t('watchdog.fa_metric_ratios')}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {[
          ['x-height', pctOfUpm(mx.x_height, mx.upm)],
          ['cap height', pctOfUpm(mx.cap_height, mx.upm)],
          ['ascender', pctOfUpm(mx.ascender, mx.upm)],
          ['descender', pctOfUpm(mx.descender, mx.upm)],
          ['x / cap', mx.x_height && mx.cap_height ? (mx.x_height / mx.cap_height).toFixed(3) : null],
          [t('watchdog.fa_width_ratio'), em(subject?.fp.metrics.aspect_avg)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-panel-2 px-3 py-2 ring-1 ring-line-soft">
            <p className="text-[10px] uppercase tracking-wider text-ink-4">{k}</p>
            <p className="font-mono text-sm tabular-nums text-ink">{v ?? '—'}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function MatchRow({ rank, match, children }) {
  const { t } = useI18n();
  const e = match.entry;
  return (
    <li className="space-y-3 px-4 py-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono text-[11px] text-ink-4">#{rank}</span>
        <span className="rounded bg-forge px-1.5 py-0.5 font-mono text-[10px] font-semibold text-lime-400 ring-1 ring-line-strong">{e.tracking_code}</span>
        <span className="min-w-0 truncate font-medium text-ink">
          {e.name}
          {e.style_name && <span className="text-ink-3"> · {e.style_name}</span>}
        </span>
        <SourceBadge source={e.source} />
        <span className="ml-auto flex items-center gap-2">
          <span className="font-display text-xl font-semibold tabular-nums text-ink">{match.score}%</span>
          <VerdictBadge verdict={match.verdict} />
        </span>
      </div>
      <ScoreBar value={match.score} verdict={match.verdict} />
      {children}
      <ReasonList reasons={match.reasons} />
      <p className="text-[10px] uppercase tracking-wider text-ink-4">{t(`watchdog.confidence_${match.confidence}`)}</p>
    </li>
  );
}

function SideBySide({ subjectFont, entry, sample }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="min-w-0 rounded-lg bg-forge px-3 py-2 ring-1 ring-line-soft">
        <p className="text-[10px] uppercase tracking-wider text-ink-4">{t('watchdog.side_subject')}</p>
        <p className="truncate text-2xl leading-snug text-ink" style={{ fontFamily: subjectFont }}>
          {sample}
        </p>
      </div>
      <div className="min-w-0 rounded-lg bg-forge px-3 py-2 ring-1 ring-line-soft">
        <p className="text-[10px] uppercase tracking-wider text-ink-4">{t('watchdog.side_candidate')}</p>
        <p className="truncate text-2xl leading-snug text-ink" style={{ fontFamily: entry.cssFont }}>
          {sample}
        </p>
      </div>
    </div>
  );
}

export default function FontForensicsPanel() {
  const { t, tError } = useI18n();
  const toast = useToast();
  const [state, setState] = useState(null); // { file, report, face, subject, matches }
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const faceRef = useRef(null);

  useEffect(() => () => releaseExternalFace(faceRef.current), []);

  function reset() {
    releaseExternalFace(faceRef.current);
    faceRef.current = null;
    setState(null);
  }

  async function onFile(file) {
    const ext = `.${(file.name.split('.').pop() || '').toLowerCase()}`;
    if (!ACCEPTED_EXT.includes(ext)) {
      toast(t('watchdog.fa_bad_ext', { ext: ACCEPTED_EXT.join(' / ') }), 'error');
      return;
    }
    setBusy(true);
    reset();
    try {
      const buffer = await file.arrayBuffer();
      const report = await xrayBuffer(buffer, file.name);
      const face = await registerExternalFace(buffer);
      faceRef.current = face;
      if (!face) {
        setState({ file, report, face: null, subject: null, matches: [] });
        toast(t('watchdog.fa_no_face'), 'error');
        return;
      }
      const { subject, matches } = await analyzeFontAgainstCatalog(report, face);
      setState({ file, report, face, subject, matches });
    } catch (e) {
      toast(`${file.name}: ${tError(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function saveToCatalog() {
    if (!state?.file || !window.confirm(t('watchdog.fa_save_confirm'))) return;
    setSaving(true);
    try {
      const res = await uploadAndXray(state.file, { author: 'Font Watchdog' });
      toast(t('watchdog.fa_saved', { code: res.font.tracking_code, name: res.font.name }), 'success');
    } catch (e) {
      toast(tError(e), 'error');
    } finally {
      setSaving(false);
    }
  }

  if (!state) {
    return (
      <div className="space-y-4">
        <Dropzone
          accept={ACCEPTED_EXT.join(',')}
          onFile={onFile}
          busy={busy}
          icon={busy ? Loader2 : FileSearch}
          title={busy ? t('watchdog.fa_running') : t('watchdog.fa_drop')}
          hint={t('watchdog.fa_drop_hint')}
        />
        <p className="flex items-center gap-1.5 text-xs text-ink-4">
          <Lock className="size-3.5" aria-hidden="true" />
          {t('watchdog.local_only')}
        </p>
      </div>
    );
  }

  const top = state.matches[0];
  const flagged = state.matches.filter((m) => m.verdict !== 'LOW').length;
  const md = state.report.summary.metadata;

  return (
    <div className="space-y-6">
      <div className="metal-panel flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-line bg-panel px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-4">{t('watchdog.fa_subject')}</p>
          <p className="truncate font-display text-lg font-semibold text-ink" style={state.face ? { fontFamily: state.face.cssFont } : undefined}>
            {md.family ?? state.file.name} {md.subfamily && <span className="font-sans text-sm font-normal text-ink-3">· {md.subfamily}</span>}
          </p>
        </div>
        {top && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-ink-3">{t('watchdog.fa_top_verdict')}</span>
            <VerdictBadge verdict={verdictOf(top.score)} />
            <span className="font-mono text-xs text-ink-4">{t('watchdog.fa_flagged', { n: flagged })}</span>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={saveToCatalog} disabled={saving}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            {t('watchdog.fa_save')}
          </Button>
          <Button size="sm" variant="ghost" onClick={reset}>
            <RotateCcw className="size-3.5" />
            {t('watchdog.fa_another')}
          </Button>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Forensics report={state.report} subject={state.subject} />
        <Card title={t('watchdog.fa_ranking')} icon={ListOrdered} bodyClassName="p-0">
          {!state.matches.length ? (
            <div className="p-4">
              <Empty icon={FileSearch} title={t('watchdog.no_candidates')} />
            </div>
          ) : (
            <ol className="divide-y divide-line-soft">
              {state.matches.slice(0, 10).map((m, i) => (
                <MatchRow key={m.entry.id} rank={i + 1} match={m}>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    <SubScore label={t('watchdog.sub_visual')} value={m.breakdown.visual} />
                    <SubScore label={t('watchdog.sub_key_letters')} value={m.breakdown.key_letters} />
                    <SubScore label={t('watchdog.sub_metric')} value={m.breakdown.metric} />
                    <SubScore label={t('watchdog.sub_width')} value={m.breakdown.width} />
                    <SubScore label={t('watchdog.sub_name')} value={m.breakdown.name} />
                  </div>
                  <SideBySide subjectFont={state.face?.cssFont} entry={m.entry} sample={SAMPLE} />
                </MatchRow>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}
