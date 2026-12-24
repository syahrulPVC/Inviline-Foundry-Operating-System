import { CircleCheck, CircleMinus, TriangleAlert } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { FOUNDRY_OFFICIAL } from '../../services/foundryCheck.js';
import { cx } from '../ui.jsx';

const ICONS = { ok: [CircleCheck, 'text-emerald-400'], bad: [TriangleAlert, 'text-amber-400'], skip: [CircleMinus, 'text-ink-3'] };

/** Dua pemeriksaan validator MyFonts. `files` = [{ name?, foundry?: { charset, bearings? }, error? }]; tanpa `bearings` = sketch. */
export default function FoundryChecks({ files }) {
  const { t } = useI18n();
  const read = files.filter((f) => f.foundry);
  const gaps = read.filter(({ foundry: { charset: c } }) => c.missing.length || c.unusual.length);
  const measured = read.filter((f) => f.foundry.bearings);
  const off = measured.filter((f) => f.foundry.bearings.off.length);
  const unmeasured = measured.filter((f) => !f.foundry.bearings.checked);
  const bearing = off.length ? 'bad' : measured.length > unmeasured.length ? 'ok' : 'skip';
  return (
    <section aria-label={t('foundry.title')} className="rounded-lg bg-field px-3 py-3 text-[13px] ring-1 ring-line">
      <h4 className="font-semibold text-ink">{t('foundry.title')}</h4>
      {files.filter((f) => f.error).map((f, i) => (
        <p key={i} role="alert" className="mt-2 break-words text-rose-200">{f.name}: {f.error.code ? t(`errors.${f.error.code}`, f.error.params) : f.error.message}</p>
      ))}
      {read.length > 0 && (
        <ul className="mt-1 divide-y divide-line-soft">
          <Check state={gaps.length ? 'bad' : 'ok'} title={t(gaps.length ? 'foundry.charset_bad' : 'foundry.charset_ok')}>
            <p className="text-ink-3">{t('foundry.charset_hint', { total: read[0].foundry.charset.total, official: FOUNDRY_OFFICIAL })}</p>
            {gaps.map(({ name, foundry: { charset: c } }, i) => (
              <div key={i} className="space-y-1.5">
                <FileLine name={name}>{c.total - c.missing.length - c.unusual.length}/{c.total}</FileLine>
                {c.missing.length > 0 && <Chars label={t('foundry.missing')} chars={c.missing} />}
                {c.unusual.length > 0 && <Chars label={t('foundry.unusual')} chars={c.unusual} />}
              </div>
            ))}
          </Check>
          <Check state={bearing} title={t(`foundry.bearing_${bearing}`)}>
            {!measured.length && <p className="text-ink-3">{t('foundry.bearing_sketch')}</p>}
            {off.length > 0 && <p className="text-ink-3">{t('foundry.bearing_hint')}</p>}
            {off.map(({ name, foundry }, i) => (
              <div key={i} className="space-y-1.5">
                <FileLine name={name} />
                <Chars chars={foundry.bearings.off.map((b) => `${b.char}  ${b.left} / ${b.right}`)} />
              </div>
            ))}
            {unmeasured.map((f, i) => <p key={i} className="break-words text-ink-3">{t(f.foundry.bearings.skipped ? 'foundry.bearing_italic' : 'foundry.bearing_none', { name: f.name })}</p>)}
          </Check>
        </ul>
      )}
    </section>
  );
}

function Check({ state, title, children }) {
  const [Icon, tone] = ICONS[state];
  return (
    <li className="space-y-2 py-3 last:pb-0">
      <p className="flex items-start gap-2 font-medium text-ink">
        <Icon className={cx('mt-0.5 size-4 shrink-0', tone)} aria-hidden="true" />
        {title}
      </p>
      {children}
    </li>
  );
}

function FileLine({ name, children }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2">
      {name && <span className="font-medium break-all text-ink">{name}</span>}
      <span className="font-mono text-[11px] text-ink-3 tabular-nums">{children}</span>
    </p>
  );
}

function Chars({ label, chars }) {
  return (
    <div className="space-y-1">
      {label && <p className="text-ink-2">{label}</p>}
      <p className="flex flex-wrap gap-1">
        {chars.map((c) => <span key={c} className="min-w-6 rounded border border-line-strong bg-panel px-1.5 text-center font-mono text-[13px] leading-6 whitespace-pre text-ink">{c}</span>)}
      </p>
    </div>
  );
}
