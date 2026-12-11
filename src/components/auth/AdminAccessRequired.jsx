import { useEffect, useRef } from 'react';
import { ArrowLeft, Check, LockKeyhole, LogOut, ShieldAlert, Users, X } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { useSession } from '../../hooks/useAuth.js';
import { logout } from '../../services/authService.js';
import { TEAM_HOME } from '../../services/accessPolicy.js';
import { Button } from '../ui.jsx';

/** Ringkasan cakupan peran Tim (kunci i18n `access.team_can_<id>` / `access.team_cannot_<id>`). */
const TEAM_CAN = ['production', 'qc', 'coverage', 'readiness'];
const TEAM_CANNOT = ['ledger', 'core', 'data'];

/**
 * Layar "Admin Access Required" — dirender oleh Shell menggantikan modul bila sesi
 * ber-peran `team` membuka rute khusus admin (lewat sidebar, tautan, atau hash langsung).
 */
export default function AdminAccessRequired({ moduleLabel, navigate }) {
  const { t } = useI18n();
  const session = useSession();
  const headingRef = useRef(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [moduleLabel]);

  return (
    <div className="flex min-h-full items-center justify-center px-5 py-10 sm:px-8">
      <section
        aria-labelledby="access-title"
        className="metal-panel brushed-steel relative w-full max-w-[560px] min-w-0 overflow-hidden rounded-2xl border border-line-strong p-6 sm:p-8"
      >
        <span aria-hidden="true" className="pointer-events-none absolute -top-10 -right-8 text-[10rem] leading-none text-transparent select-none [-webkit-text-stroke:1px_rgb(255_255_255/0.05)]">
          403
        </span>
        <div className="relative flex items-start gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-amber-500/10 text-amber-300 ring-1 ring-amber-500/30">
            <ShieldAlert className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold tracking-[0.16em] text-amber-300/90 uppercase">
              <LockKeyhole className="size-3" aria-hidden="true" />
              {t('access.kicker')}
            </p>
            <h1 id="access-title" ref={headingRef} tabIndex={-1} className="mt-1 font-display text-2xl font-semibold tracking-tight text-ink focus:outline-none">
              {t('access.title')}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-3">{t('access.lead', { module: moduleLabel })}</p>
          </div>
        </div>

        <div className="relative mt-6 grid gap-3 sm:grid-cols-2">
          <ScopeList title={t('access.team_can')} items={TEAM_CAN.map((id) => t(`access.team_can_${id}`))} ok />
          <ScopeList title={t('access.team_cannot')} items={TEAM_CANNOT.map((id) => t(`access.team_cannot_${id}`))} />
        </div>

        {session && (
          <p className="relative mt-5 flex min-w-0 flex-wrap items-center gap-2 rounded-lg bg-field px-3 py-2 text-[12.5px] text-ink-3 ring-1 ring-line">
            <Users className="size-3.5 shrink-0 text-sky-300" aria-hidden="true" />
            <span>{t('access.signed_in_as')}</span>
            <span className="min-w-0 truncate font-mono text-[12px] text-ink">{session.email}</span>
            <RoleBadge role={session.role} />
          </p>
        )}

        <div className="relative mt-6 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => navigate(TEAM_HOME)}>
            <ArrowLeft className="size-4" aria-hidden="true" /> {t('access.back')}
          </Button>
          <Button onClick={logout} title={t('auth.logout_hint')}>
            <LogOut className="size-4" aria-hidden="true" /> {t('access.switch_account')}
          </Button>
        </div>
        <p className="relative mt-4 text-[11.5px] text-ink-4">{t('access.ask_admin')}</p>
      </section>
    </div>
  );
}

function ScopeList({ title, items, ok = false }) {
  const Icon = ok ? Check : X;
  return (
    <div className="min-w-0 rounded-lg bg-panel/80 p-3 ring-1 ring-line">
      <p className="mb-1.5 font-mono text-[10px] font-semibold tracking-[0.14em] text-ink-4 uppercase">{title}</p>
      <ul className="space-y-1 text-[12.5px] text-ink-2">
        {items.map((label) => (
          <li key={label} className="flex items-start gap-1.5">
            <Icon className={ok ? 'mt-0.5 size-3.5 shrink-0 text-lime-400' : 'mt-0.5 size-3.5 shrink-0 text-rose-400'} aria-hidden="true" />
            <span className="min-w-0">{label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Badge peran sesi (`Admin` / `Team`) — dipakai di sidebar & layar pembatasan akses. */
export function RoleBadge({ role, compact = false }) {
  const { t } = useI18n();
  if (!role) return null;
  const admin = role === 'admin';
  return (
    <span
      className={
        'inline-flex shrink-0 items-center rounded font-mono font-semibold tracking-[0.12em] uppercase ring-1 ' +
        (compact ? 'px-1 text-[8.5px] leading-[14px] ' : 'px-1.5 text-[9.5px] leading-4 ') +
        (admin ? 'bg-lime-400/10 text-lime-300 ring-lime-400/35' : 'bg-sky-400/10 text-sky-300 ring-sky-400/35')
      }
    >
      <span className="sr-only">{t('auth.session_role')}: </span>
      {compact ? t(`auth.badge_short_${role}`) : t(`auth.badge_role_${role}`)}
    </span>
  );
}
