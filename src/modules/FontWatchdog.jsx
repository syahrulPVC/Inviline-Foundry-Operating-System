import { Fingerprint, FileSearch, ImageUp } from 'lucide-react';
import { PageHeader, cx } from '../components/ui.jsx';
import { useI18n } from '../i18n/index.jsx';
import IndexPanel from '../components/watchdog/IndexPanel.jsx';
import FontForensicsPanel from '../components/watchdog/FontForensicsPanel.jsx';
import ImageCheckPanel from '../components/watchdog/ImageCheckPanel.jsx';
import { THRESHOLDS } from '../services/fontWatchdog.js';
import { VerdictBadge } from '../components/watchdog/shared.jsx';

/**
 * Modul 6 — Polisi Font (Font Watchdog: Similarity & Forensics).
 * Sub-tab: indeks sidik jari internal, Mode A (file font), Mode B (gambar).
 * Panel tetap ter-mount saat berpindah tab agar hasil analisis tidak hilang.
 */
const TABS = [
  { id: 'index', icon: Fingerprint, label: 'watchdog.tab_index', hint: 'watchdog.tab_index_hint' },
  { id: 'font', icon: FileSearch, label: 'watchdog.tab_font', hint: 'watchdog.tab_font_hint' },
  { id: 'image', icon: ImageUp, label: 'watchdog.tab_image', hint: 'watchdog.tab_image_hint' },
];

export default function FontWatchdog({ view, navigate }) {
  const { t } = useI18n();
  const active = TABS.some((x) => x.id === view) ? view : 'font';

  return (
    <div>
      <PageHeader
        index={6}
        title={t('nav.watchdog')}
        subtitle={t('watchdog.subtitle')}
        actions={
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3" aria-label={t('watchdog.legend')}>
            <VerdictBadge verdict="LOW" />
            <span className="font-mono text-ink-4">&lt;{THRESHOLDS.review}%</span>
            <VerdictBadge verdict="REVIEW" />
            <span className="font-mono text-ink-4">
              {THRESHOLDS.review}–{THRESHOLDS.high - 1}%
            </span>
            <VerdictBadge verdict="HIGH" />
            <span className="font-mono text-ink-4">≥{THRESHOLDS.high}%</span>
          </div>
        }
      />
      <div className="space-y-6 p-8">
        <div role="tablist" aria-label={t('nav.watchdog')} className="grid gap-2 md:grid-cols-3">
          {TABS.map(({ id, icon: Icon, label, hint }) => (
            <button
              key={id}
              role="tab"
              id={`wd-tab-${id}`}
              aria-selected={active === id}
              aria-controls={`wd-panel-${id}`}
              onClick={() => navigate('watchdog', null, id)}
              className={cx(
                'metal-panel flex min-w-0 items-start gap-3 rounded-xl border px-4 py-3 text-left',
                active === id ? 'border-line-bright ring-1 ring-lime-400/50' : 'border-line hover:border-line-strong',
              )}
            >
              <Icon className={cx('mt-0.5 size-4 shrink-0', active === id ? 'text-lime-400' : 'text-ink-3')} aria-hidden="true" />
              <span className="min-w-0">
                <span className="block font-display text-sm font-semibold text-ink">{t(label)}</span>
                <span className="block text-xs text-ink-3">{t(hint)}</span>
              </span>
            </button>
          ))}
        </div>
        {TABS.map(({ id }) => (
          <section key={id} role="tabpanel" id={`wd-panel-${id}`} aria-labelledby={`wd-tab-${id}`} hidden={active !== id}>
            {id === 'index' && <IndexPanel active={active === 'index'} />}
            {id === 'font' && <FontForensicsPanel />}
            {id === 'image' && <ImageCheckPanel />}
          </section>
        ))}
      </div>
    </div>
  );
}
