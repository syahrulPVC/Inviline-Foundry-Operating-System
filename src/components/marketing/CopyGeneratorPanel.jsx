import { useEffect, useRef, useState } from 'react';
import { Sparkles, Loader2, ClipboardCopy, Check, Bot, FileWarning } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { useToast } from '../Toaster.jsx';
import { Card, PhaseBadge, cx } from '../ui.jsx';
import { requestCopy, saveCopyDraft } from '../../services/copyService.js';
import { COPY_FIELDS, LIMITS, captionWithHashtags } from '../../services/copyGenerator.js';

/** Teks satu field draf untuk ditampilkan/disalin. */
function fieldText(fields, key) {
  if (!fields) return '';
  if (key === 'caption') return captionWithHashtags(fields);
  if (key === 'included') return (fields.included ?? []).map((i) => `• ${i}`).join('\n');
  return fields[key] ?? '';
}

export default function CopyGeneratorPanel({ font, kit }) {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const abortRef = useRef(null);

  const drafts = Array.isArray(kit?.copy_drafts) ? kit.copy_drafts.filter((d) => d && d.fields) : [];
  const draft = drafts.find((d) => d.id === selectedId) ?? drafts[0] ?? null;

  // Ganti font → batalkan permintaan berjalan & kembali ke draf terbaru.
  useEffect(() => {
    setSelectedId(null);
    return () => abortRef.current?.abort();
  }, [font?.id]);

  const reasonText = (code) => {
    if (!code) return '';
    const key = `marketing.ai_reason.${code}`;
    const out = t(key);
    return out === key ? t('marketing.ai_reason.other', { code }) : out;
  };

  async function generate() {
    if (!font || loading) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    try {
      const result = await requestCopy(font, kit, { signal: ctrl.signal });
      const entry = saveCopyDraft(font, kit, result);
      setSelectedId(entry.id);
      if (result.source === 'claude') toast(t('marketing.ai_toast_claude', { name: font.name }), 'success');
      else toast(t('marketing.ai_toast_fallback', { name: font.name, reason: reasonText(result.reason) }), 'info');
    } catch (err) {
      if (err?.name !== 'AbortError') toast(t('marketing.ai_toast_error', { error: err?.message ?? String(err) }), 'error');
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
      setLoading(false);
    }
  }

  async function copyField(key) {
    try {
      await navigator.clipboard.writeText(fieldText(draft?.fields, key));
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      /* clipboard tidak tersedia */
    }
  }

  const isClaude = draft?.source === 'claude';

  return (
    <Card title={t('marketing.ai_title')} icon={Sparkles} actions={<PhaseBadge phase={3} />}>
      <p className="text-xs text-ink-3">{t('marketing.ai_intro')}</p>

      {draft && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
          <span
            className={cx(
              'flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold',
              isClaude ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30' : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30',
            )}
            data-testid="copy-source-badge"
          >
            {isClaude ? <Bot className="size-3" /> : <FileWarning className="size-3" />}
            {isClaude ? t('marketing.ai_source_claude') : t('marketing.ai_source_fallback')}
          </span>
          {isClaude && draft.model && <span className="font-mono text-ink-4">{draft.model}</span>}
          <span className="text-ink-4">
            {fmtDate(draft.created_at)}
            {draft.created_by ? ` · ${t('marketing.ai_by', { who: draft.created_by })}` : ''}
          </span>
          {drafts.length > 1 && (
            <select value={draft.id} onChange={(e) => setSelectedId(e.target.value)} className="ml-auto rounded-md border border-line-strong px-1.5 py-0.5 text-[11px]" aria-label={t('marketing.ai_history')}>
              {drafts.map((d, i) => (
                <option key={d.id} value={d.id}>
                  #{drafts.length - i} · {d.source === 'claude' ? 'Claude' : 'Fallback'} · {fmtDate(d.created_at)}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {draft && !isClaude && <p className="mt-2 rounded-md bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-200">{t('marketing.ai_fallback_hint', { reason: reasonText(draft.reason) })}</p>}

      <div className={cx('mt-4 space-y-2', loading && 'animate-pulse')} aria-busy={loading}>
        {COPY_FIELDS.map((k) => {
          const text = fieldText(draft?.fields, k);
          return (
            <div key={k} className="rounded-md border border-line bg-panel-2 px-3 py-2 text-xs">
              <div className="flex items-center justify-between gap-2 text-ink-3">
                <span>{t(`marketing.tpl_${k}`)}</span>
                <span className="flex items-center gap-2">
                  {k === 'listing_title' && text && (
                    <span className={cx('font-mono text-[10px]', text.length > LIMITS.listing_title ? 'text-rose-400' : 'text-ink-4')}>{t('marketing.ai_chars', { n: text.length, max: LIMITS.listing_title })}</span>
                  )}
                  {text ? (
                    <button onClick={() => copyField(k)} className="flex items-center gap-1 text-ink-3 hover:text-ink" aria-label={`${t('marketing.ai_copy')} ${t(`marketing.tpl_${k}`)}`}>
                      {copiedKey === k ? <Check className="size-3.5 text-emerald-400" /> : <ClipboardCopy className="size-3.5" />}
                    </button>
                  ) : (
                    <span className="font-mono text-[10px] text-ink-4">template</span>
                  )}
                </span>
              </div>
              {text && <p className={cx('mt-1.5 whitespace-pre-line text-ink', k === 'listing_title' && 'font-semibold')}>{text}</p>}
            </div>
          );
        })}
        {!draft && !loading && <p className="text-[11px] text-ink-4">{t('marketing.ai_empty')}</p>}
      </div>

      <button
        onClick={generate}
        disabled={loading || !font}
        className={cx(
          'mt-4 flex w-full items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium transition',
          loading ? 'cursor-wait bg-steel-2 text-ink-3' : 'bg-lime-400 font-semibold text-forge hover:bg-lime-300',
        )}
      >
        {loading ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        {loading ? t('marketing.ai_loading') : draft ? t('marketing.ai_regenerate') : t('marketing.ai_button')}
      </button>
    </Card>
  );
}
