import { CircleCheck, CircleMinus, Info, TriangleAlert } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { familyGaps } from '../../services/foundryCheck.js';
import { cx } from '../ui.jsx';

const ICONS = { ok: [CircleCheck, 'text-emerald-400'], bad: [TriangleAlert, 'text-amber-400'], info: [Info, 'text-sky-400'], skip: [CircleMinus, 'text-ink-3'] };
const MAX_CHARS = 64;
/** Dikirim ke reviewer MyFonts, jadi selalu bahasa Inggris. */
const DOUBLE_NOTE = 'This is an all-caps font. The lowercase characters are intentionally double-mapped to the uppercase glyphs.';

/**
 * Pemeriksaan & anjuran MyFonts. `files` = [{ name?, foundry?, error?, family?, codepoints? }];
 * sketch tidak membawa `bearings` / `extras`, dan `codepoints` hanya ada saat file font diunggah.
 * `charset={false}`: karakter minimum sudah tampil sebagai set wajib tier.
 */
export default function FoundryChecks({ files, charset = true }) {
  const { t } = useI18n();
  const read = files.filter((f) => f.foundry);
  // Font non-Latin tanpa huruf Latin diterima MyFonts, jadi set Latin tidak dinilai.
  const latin = read.filter(({ foundry: { scripts: s } }) => !s || s.latin);
  const gaps = latin.filter(({ foundry: { charset: c } }) => c.missing.length || c.unusual.length);
  const money = latin.filter((f) => f.foundry.currency.length);
  const empty = read.filter((f) => f.foundry.caps?.state === 'empty');
  const double = read.filter((f) => f.foundry.caps?.state === 'double');
  const families = familyGaps(read.filter((f) => f.codepoints));
  const uneven = families.filter((f) => f.gaps.length);
  const scripts = read.filter((f) => f.foundry.scripts);
  const extras = read.filter((f) => f.foundry.extras);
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
          {charset && latin.length > 0 && (
            <Check state={gaps.length ? 'bad' : 'ok'} title={t(gaps.length ? 'foundry.charset_bad' : 'foundry.charset_ok')} hint={t('foundry.charset_hint', { total: latin[0].foundry.charset.total })}>
              {gaps.map(({ name, foundry: { charset: c } }, i) => (
                <File key={i} name={name} note={`${c.total - c.missing.length - c.unusual.length}/${c.total}`}>
                  <Chars label={t('foundry.missing')} chars={c.missing} />
                  <Chars label={t('foundry.unusual')} chars={c.unusual} />
                </File>
              ))}
            </Check>
          )}
          {latin.length > 0 && (
            <Check state={money.length ? 'bad' : 'ok'} title={t(money.length ? 'foundry.currency_bad' : 'foundry.currency_ok')} hint={money.length ? t('foundry.currency_hint') : null}>
              {money.map((f, i) => <File key={i} name={f.name}><Chars chars={f.foundry.currency} /></File>)}
            </Check>
          )}
          {empty.length > 0 && <Check state="bad" title={t('foundry.caps_empty')} hint={t('foundry.caps_empty_hint')}>{empty.map((f, i) => f.name && <File key={i} name={f.name} />)}</Check>}
          {double.length > 0 && (
            <Check state="bad" title={t('foundry.caps_double')} hint={t('foundry.caps_double_hint')}>
              {double.map((f, i) => <File key={i} name={f.name}><Chars chars={f.foundry.caps.chars} /></File>)}
              <p className="text-ink-2">{t('foundry.caps_note')}</p>
              <p lang="en" className="rounded border border-line-strong bg-panel px-2 py-1.5 text-ink select-all">{DOUBLE_NOTE}</p>
            </Check>
          )}
          {families.length > 0 && (
            <Check state={uneven.length ? 'bad' : 'ok'} title={t(uneven.length ? 'foundry.family_bad' : 'foundry.family_ok')} hint={uneven.length ? t('foundry.family_hint') : null}>
              {uneven.map((x) => (
                <div key={x.family} className="space-y-2">
                  <p className="text-ink-2">{t('foundry.family_name', { family: x.family, count: x.size })}</p>
                  {x.gaps.map((g, i) => <File key={i} name={g.name} note={t('submissions.suggest_need', { count: g.missing.length })}><Chars chars={g.missing} /></File>)}
                </div>
              ))}
            </Check>
          )}
          <Check state={bearing} title={t(`foundry.bearing_${bearing}`)} hint={off.length ? t('foundry.bearing_hint') : measured.length ? null : t('foundry.bearing_sketch')}>
            {off.map((f, i) => <File key={i} name={f.name}><Chars chars={f.foundry.bearings.off.map((b) => `${b.char}  ${b.left} / ${b.right}`)} /></File>)}
            {unmeasured.map((f, i) => <p key={i} className="break-words text-ink-3">{t(f.foundry.bearings.skipped ? 'foundry.bearing_italic' : 'foundry.bearing_none', { name: f.name })}</p>)}
          </Check>
          {scripts.length > 0 && (
            <Check state="info" title={t('foundry.script_title')}>
              {scripts.map((f, i) => (
                <File key={i} name={f.name} note={f.foundry.scripts.scripts.join(', ')}>
                  <p className="text-ink-3">{t(f.foundry.scripts.latin ? 'foundry.script_latin' : 'foundry.script_only')}</p>
                </File>
              ))}
            </Check>
          )}
          {extras.length > 0 && (
            <Check state="info" title={t('foundry.extras_title')} hint={t('foundry.extras_hint')}>
              {extras.map((f, i) => (
                <File key={i} name={f.name}>
                  <ul className="space-y-0.5 text-ink-2">
                    {f.foundry.extras.map((x) => (
                      <li key={x.id}>{t(`foundry.extra_${x.id}`)}: {x.tags.length ? <span className="font-mono text-ink">{x.tags.join(', ')}</span> : <span className="text-ink-3">{t('foundry.extra_none')}</span>}</li>
                    ))}
                  </ul>
                </File>
              ))}
            </Check>
          )}
        </ul>
      )}
    </section>
  );
}

function Check({ state, title, hint, children }) {
  const [Icon, tone] = ICONS[state];
  return (
    <li className="space-y-2 py-3 last:pb-0">
      <p className="flex items-start gap-2 font-medium text-ink">
        <Icon className={cx('mt-0.5 size-4 shrink-0', tone)} aria-hidden="true" />
        {title}
      </p>
      {hint && <p className="text-ink-3">{hint}</p>}
      {children}
    </li>
  );
}

function File({ name, note, children }) {
  return (
    <div className="space-y-1.5">
      {(name || note) && (
        <p className="flex flex-wrap items-baseline gap-x-2">
          {name && <span className="font-medium break-all text-ink">{name}</span>}
          {note && <span className="font-mono text-[11px] text-ink-3 tabular-nums">{note}</span>}
        </p>
      )}
      {children}
    </div>
  );
}

function Chars({ label, chars }) {
  if (!chars.length) return null;
  return (
    <div className="space-y-1">
      {label && <p className="text-ink-2">{label}</p>}
      <p className="flex flex-wrap gap-1">
        {chars.slice(0, MAX_CHARS).map((c) => <span key={c} className="min-w-6 rounded border border-line-strong bg-panel px-1.5 text-center font-mono text-[13px] leading-6 whitespace-pre text-ink">{c}</span>)}
      </p>
      {chars.length > MAX_CHARS && <p className="font-mono text-xs text-ink-3">+{chars.length - MAX_CHARS}</p>}
    </div>
  );
}
