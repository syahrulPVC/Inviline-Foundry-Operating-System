import { Rocket, Languages, PackageCheck, FileText, GitCompareArrows, Landmark } from 'lucide-react';
import { useI18n } from '../i18n/index.jsx';
import storage from '../services/storageService.js';
import { JUMP_IDS } from '../services/foundryDefs.js';
import { useAccess } from '../hooks/useAuth.js';
import { cx } from './ui.jsx';

/**
 * Lompat cepat lintas modul: membuka modul terkait dengan font yang sama
 * langsung terpilih (rute #/<modul>/<fontId>). Aman untuk modul yang datanya
 * masih kosong — setiap modul sudah menampilkan empty state sendiri.
 */
const JUMP_ICONS = { readiness: Rocket, coverage: Languages, bundle: PackageCheck, listing: FileText, cannibal: GitCompareArrows, ledger: Landmark };
export const JUMP_TARGETS = JUMP_IDS.map((id) => ({ id, icon: JUMP_ICONS[id] }));

/** Modul yang memakai "font fokus" bersama (diingat lintas sesi). */
const FOCUS_MODULES = new Set(['coverage', 'bundle', 'listing']);
// Sama dengan FOCUS_PREF di ListingVault.jsx (tidak diimpor agar modul lazy tetap terpisah).
const FOCUS_PREF = 'release_focus_font';
function rememberFocus(id) {
  if (id && storage.getPref(FOCUS_PREF, null) !== id) storage.setPref(FOCUS_PREF, id);
}

export function jumpTo(navigate, mod, fontId, view = null) {
  if (fontId && FOCUS_MODULES.has(mod)) rememberFocus(fontId);
  navigate(mod, fontId ?? null, view);
}

export default function QuickJump({ font, navigate, exclude = [], compact = false, className }) {
  const { t } = useI18n();
  const access = useAccess();
  if (!font) return null;
  // Modul khusus admin (mis. Ledger) tidak ditawarkan untuk peran tim.
  const targets = JUMP_TARGETS.filter((x) => !exclude.includes(x.id) && access.canRoute({ mod: x.id }));
  return (
    <div className={cx('flex flex-wrap items-center gap-1', className)} role="group" aria-label={t('jump.label', { name: font.name })}>
      {!compact && <span className="mr-1 font-mono text-[10px] font-semibold tracking-[0.12em] text-ink-4 uppercase">{t('jump.title')}</span>}
      {targets.map(({ id, icon: Icon }) => (
        <button
          key={id}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            jumpTo(navigate, id, font.id);
          }}
          title={t(`jump.hint_${id}`, { name: font.name })}
          aria-label={t(`jump.hint_${id}`, { name: font.name })}
          className={cx(
            'inline-flex cursor-pointer items-center gap-1 rounded-md bg-steel text-ink-2 ring-1 ring-line-strong ring-inset transition-colors duration-180 hover:bg-steel-2 hover:text-ink',
            compact ? 'size-7 justify-center' : 'h-7 px-2 text-[11.5px]',
          )}
        >
          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
          {!compact && <span>{t(`jump.to_${id}`)}</span>}
        </button>
      ))}
    </div>
  );
}
