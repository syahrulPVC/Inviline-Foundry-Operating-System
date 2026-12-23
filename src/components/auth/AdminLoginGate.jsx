import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FlaskConical,
  Grid3x3,
  KeyRound,
  Languages,
  LifeBuoy,
  Loader2,
  Lock,
  Mail,
  PenTool,
  MessageSquare,
  Rocket,
  ShieldCheck,
  Store,
  TriangleAlert,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react';
import { LANGS, useI18n } from '../../i18n/index.jsx';
import { useSession } from '../../hooks/useAuth.js';
import { AuthError, LOGIN_TABS, getAdminContact, getAuthEnvironment, login, loginSupabase } from '../../services/authService.js';
import { cx } from '../ui.jsx';
import { APP_VERSION } from '../sidebar/Sidebar.jsx';

const LOGIN_HASH = '#/login';
const HOME_HASH = '#/control';

const FLOW = [
  { id: 'production', icon: FlaskConical },
  { id: 'coverage', icon: Grid3x3 },
  { id: 'distribution', icon: Store },
  { id: 'readiness', icon: Rocket },
];
const ROLE_ICON = { admin: ShieldCheck, team: Users, font_designer: PenTool };

/** Hash rute internal yang layak dipulihkan setelah login (bukan #/login / kosong). */
function internalHash(hash) {
  return hash && hash !== '#' && hash !== '#/' && hash !== LOGIN_HASH ? hash : null;
}

/**
 * Gerbang aplikasi: tanpa sesi aktif, semua rute internal dialihkan ke #/login dan
 * layar Cover & Login Admin ditampilkan. Rute yang dibuka langsung diingat dan
 * dipulihkan setelah login berhasil; logout selalu kembali bersih ke cover.
 */
export default function AdminLoginGate({ children }) {
  const session = useSession();
  const returnTo = useRef(internalHash(window.location.hash));
  const hadSession = useRef(Boolean(session));

  useEffect(() => {
    if (session) {
      hadSession.current = true;
      return undefined;
    }
    if (hadSession.current) {
      // Logout: jangan ingat halaman terakhir.
      hadSession.current = false;
      returnTo.current = null;
    }
    const lock = () => {
      const target = internalHash(window.location.hash);
      if (target) returnTo.current = target;
      if (window.location.hash !== LOGIN_HASH) history.replaceState(null, '', LOGIN_HASH);
    };
    lock();
    window.addEventListener('hashchange', lock);
    return () => window.removeEventListener('hashchange', lock);
  }, [session]);

  if (session?.source === 'SUPABASE' && !session.verified) return <VerifyingRole />;
  if (session) return children;
  return (
    <LoginScreen
      onSuccess={() => {
        // Ganti hash sebelum Shell dirender agar Shell langsung membaca rute tujuan.
        history.replaceState(null, '', returnTo.current ?? HOME_HASH);
        returnTo.current = null;
      }}
    />
  );
}

/** Menunggu peran dari `public.user_roles` sebelum modul apa pun dirender. */
function VerifyingRole() {
  const { t } = useI18n();
  return (
    <div role="status" className="flex h-full items-center justify-center gap-2 text-sm text-ink-3">
      <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t('auth.verifying_role')}
    </div>
  );
}

function LoginScreen({ onSuccess }) {
  const { t } = useI18n();
  const env = getAuthEnvironment();

  useEffect(() => {
    document.title = `${t('auth.doc_title')} · Inviline Foundry OS`;
  }, [t]);

  return (
    <div className="min-h-full overflow-x-hidden lg:grid lg:h-full lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
      <CoverPanel env={env} />
      <main className="flex min-w-0 items-center justify-center overflow-y-auto bg-canvas px-5 py-10 sm:px-10 lg:py-8">
        <LoginForm env={env} onSuccess={onSuccess} />
      </main>
    </div>
  );
}

// ---- Panel cover / identitas sistem
function CoverPanel({ env }) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="cover-title" className="brushed-steel relative flex min-w-0 flex-col overflow-hidden border-b border-line px-6 py-8 sm:px-10 lg:h-full lg:border-r lg:border-b-0 lg:py-10 xl:px-14">
      {/* Kisi baseline & huruf raksasa dekoratif */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60 [background-image:linear-gradient(rgb(255_255_255/0.035)_1px,transparent_1px)] [background-size:100%_32px] [mask-image:linear-gradient(180deg,transparent,black_20%,black_70%,transparent)]"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-6 -bottom-16 font-display text-[clamp(12rem,22vw,20rem)] leading-none font-bold tracking-tighter text-transparent select-none [-webkit-text-stroke:1px_rgb(255_255_255/0.07)]"
      >
        Aa
      </span>

      <header className="relative flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-lime-400 font-display text-base font-bold text-forge shadow-[inset_0_-2px_0_rgb(0_0_0/0.25),0_0_0_1px_rgb(163_230_53/0.35),0_8px_24px_-8px_rgb(163_230_53/0.45)]">
          In
        </span>
        <div className="min-w-0">
          <p className="truncate font-display text-[15px] leading-tight font-semibold tracking-tight text-ink">Inviline Foundry OS</p>
          <p className="truncate font-mono text-[10px] tracking-[0.16em] text-ink-4 uppercase">{t('auth.cover_kicker')}</p>
        </div>
      </header>

      <div className="relative mt-10 max-w-xl lg:mt-auto">
        <h1 id="cover-title" className="font-display text-[clamp(1.9rem,3.2vw,2.75rem)] leading-[1.08] font-semibold tracking-tight text-ink">
          {t('auth.cover_title')}
        </h1>
        <p className="mt-3 max-w-lg text-sm leading-relaxed text-ink-3">{t('auth.cover_lead')}</p>

        <ol className="mt-7 grid gap-2 sm:grid-cols-2">
          {FLOW.map(({ id, icon: Icon }, i) => (
            <li key={id} className="metal-panel flex min-w-0 gap-3 rounded-lg bg-panel/80 p-3 ring-1 ring-line">
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-steel text-ink-2 ring-1 ring-line-strong">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] text-lime-300 tabular-nums">0{i + 1}</span>
                  <span className="truncate text-[13px] font-semibold text-ink">{t(`auth.flow_${id}`)}</span>
                </span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-3">{t(`auth.flow_${id}_hint`)}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>

      <dl className="relative mt-8 flex flex-wrap gap-x-5 gap-y-2 border-t border-line-soft pt-4 font-mono text-[10.5px] text-ink-4 lg:mt-auto">
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">{t('auth.env_label')}</dt>
          <span className={cx('size-1.5 rounded-full', env.mode === 'PRODUCTION' ? 'bg-lime-400' : 'bg-amber-400')} aria-hidden="true" />
          <dd className="tracking-wider uppercase">{t(`auth.env_mode_${env.mode}`)}</dd>
        </div>
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">{t('auth.env_credentials')}</dt>
          <KeyRound className="size-3" aria-hidden="true" />
          <dd>{t(`auth.env_source_${env.source}`)}</dd>
        </div>
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">{t('auth.env_storage')}</dt>
          <span className="size-1.5 rounded-full bg-sky-400" aria-hidden="true" />
          <dd>{t('auth.env_storage_local')}</dd>
        </div>
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">{t('auth.env_version')}</dt>
          <dd className="rounded bg-forge px-1 leading-4 text-ink-3 ring-1 ring-line">{APP_VERSION}</dd>
        </div>
      </dl>
    </section>
  );
}

// ---- Panel form login
function LanguageToggle() {
  const { t, lang, setLang } = useI18n();
  return (
    <div role="group" aria-label={t('lang.label')} className="flex items-center gap-1 rounded-lg bg-field p-0.5 ring-1 ring-line">
      <Languages className="mx-1 size-3.5 text-ink-4" aria-hidden="true" />
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => setLang(l)}
          aria-pressed={lang === l}
          title={t(`lang.${l}`)}
          className={cx(
            'cursor-pointer rounded-md px-2 py-1 font-mono text-[11px] font-semibold tracking-wider uppercase transition-colors duration-180',
            lang === l ? 'bg-chrome text-forge' : 'text-ink-3 hover:bg-steel hover:text-ink',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

const inputBase =
  'h-10 w-full min-w-0 rounded-lg bg-field pr-3 pl-9 text-sm text-ink ring-1 ring-inset placeholder:text-ink-4 transition-[box-shadow,background-color] duration-180 focus:outline-none focus-visible:ring-2';

function LoginForm({ env, onSuccess }) {
  const { t } = useI18n();
  const uid = useId();
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState(LOGIN_TABS[0]);
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState(null); // { code, params }
  const [busy, setBusy] = useState(false);
  const idRef = useRef(null);
  const pwRef = useRef(null);

  useEffect(() => {
    idRef.current?.focus();
  }, []);

  const fieldErr = (field) =>
    error && ((field === 'id' && error.code === 'ID_REQUIRED') || (field === 'password' && (error.code === 'PASSWORD_REQUIRED' || error.code === 'INVALID_CREDENTIALS')));

  // Ganti jenis akun: bersihkan password & pesan error agar tidak tercampur antar-akun.
  const pickRole = (next) => {
    if (next === role) return;
    setRole(next);
    setPassword('');
    setError(null);
  };

  const submit = (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    // Jeda singkat agar status "memeriksa" terbaca dan percobaan beruntun melambat.
    window.setTimeout(async () => {
      try {
        if (role === 'font_designer') await loginSupabase({ id, password });
        else login({ id, password, role });
        onSuccess();
      } catch (err) {
        const next = err instanceof AuthError ? { code: err.code, params: err.params } : { code: 'NETWORK', params: {} };
        setError(next);
        setBusy(false);
        if (next.code === 'ID_REQUIRED') idRef.current?.focus();
        else if (next.code !== 'LOCKED') {
          if (next.code === 'INVALID_CREDENTIALS') setPassword('');
          pwRef.current?.focus();
        }
      }
    }, 280);
  };

  const errText = !error
    ? null
    : error.code === 'INVALID_CREDENTIALS'
      ? [t('auth.err_INVALID_CREDENTIALS', { account: t(`auth.account_${role}`) }), error.params?.left != null && t('auth.attempts_left', { count: error.params.left })].filter(Boolean).join(' ')
      : error.code === 'WRONG_ACCOUNT'
        ? t('auth.err_WRONG_ACCOUNT', { account: t(`auth.account_${error.params.other}`) })
        : error.code === 'ACCOUNT_DISABLED'
          ? t('auth.err_ACCOUNT_DISABLED', { account: t(`auth.account_${role}`) })
          : t(`auth.err_${error.code}`, error.params);

  return (
    <div className="w-full max-w-[420px] min-w-0">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 rounded-md bg-steel px-2 py-1 font-mono text-[10px] font-semibold tracking-[0.14em] text-ink-3 uppercase ring-1 ring-line-strong">
          <Lock className="size-3" aria-hidden="true" />
          {t(`auth.badge_${role}`)}
        </span>
        <LanguageToggle />
      </div>

      <h2 className="mt-6 text-2xl font-semibold tracking-tight text-ink">{t('auth.form_title')}</h2>
      <p className="mt-1.5 text-sm text-ink-3">{t(`auth.form_lead_${role}`)}</p>

      <form onSubmit={submit} noValidate className="metal-panel mt-6 space-y-4 rounded-xl border border-line bg-panel p-5">
        {errText && (
          <div role="alert" className="flex gap-2 rounded-lg bg-rose-500/10 px-3 py-2.5 text-[13px] leading-snug text-rose-200 ring-1 ring-rose-500/30">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-rose-400" aria-hidden="true" />
            <span className="min-w-0">
              {errText}
              {error.code === 'WRONG_ACCOUNT' && (
                <button
                  type="button"
                  onClick={() => {
                    setRole(error.params.other);
                    setError(null);
                    window.setTimeout(() => pwRef.current?.focus(), 0);
                  }}
                  className="mt-1.5 flex cursor-pointer items-center gap-1 font-semibold text-rose-100 underline decoration-rose-400/50 underline-offset-2 transition-colors duration-180 hover:text-white"
                >
                  {t('auth.switch_to', { account: t(`auth.account_${error.params.other}`) })}
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </span>
          </div>
        )}

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-ink-2">{t('auth.account_label')}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {LOGIN_TABS.map((r) => {
              const Icon = ROLE_ICON[r];
              const active = role === r;
              return (
                <label
                  key={r}
                  className={cx(
                    'relative flex min-w-0 cursor-pointer gap-2.5 rounded-lg p-2.5 ring-1 transition-[background-color,box-shadow] duration-180 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-lime-400',
                    active ? 'bg-steel-2 ring-line-bright shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]' : 'bg-field ring-line hover:bg-panel-2',
                    r === 'font_designer' && 'sm:col-span-2',
                  )}
                >
                  <input type="radio" name="role" value={r} checked={active} onChange={() => pickRole(r)} className="sr-only" />
                  <Icon className={cx('mt-0.5 size-4 shrink-0', active ? 'text-lime-300' : 'text-ink-4')} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-[12.5px] leading-tight font-semibold text-ink">{t(`auth.role_${r}`)}</span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-ink-3">{t(`auth.role_${r}_hint`)}</span>
                  </span>
                  {active && <BadgeCheck className="absolute top-2 right-2 size-3.5 text-lime-400" aria-hidden="true" />}
                </label>
              );
            })}
          </div>
        </fieldset>

        <div>
          <label htmlFor={`${uid}-id`} className="mb-1.5 block text-xs font-medium text-ink-2">
            {t(`auth.id_label_${role}`)}
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-4" aria-hidden="true" />
            <input
              ref={idRef}
              id={`${uid}-id`}
              name="username"
              type="text"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={id}
              onChange={(e) => setId(e.target.value)}
              placeholder={t(`auth.id_placeholder_${role}`)}
              aria-invalid={fieldErr('id') || undefined}
              className={cx(inputBase, fieldErr('id') ? 'ring-rose-500/60 focus-visible:ring-rose-400' : 'ring-line-strong focus-visible:ring-lime-400')}
            />
          </div>
        </div>

        <div>
          <label htmlFor={`${uid}-pw`} className="mb-1.5 block text-xs font-medium text-ink-2">
            {t(`auth.password_label_${role}`)}
          </label>
          <div className="relative">
            <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-4" aria-hidden="true" />
            <input
              ref={pwRef}
              id={`${uid}-pw`}
              name="password"
              type={showPw ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('auth.password_placeholder')}
              aria-invalid={fieldErr('password') || undefined}
              className={cx(inputBase, 'pr-11', fieldErr('password') ? 'ring-rose-500/60 focus-visible:ring-rose-400' : 'ring-line-strong focus-visible:ring-lime-400')}
            />
            <button
              type="button"
              onClick={() => setShowPw((s) => !s)}
              aria-pressed={showPw}
              aria-label={t(showPw ? 'auth.password_hide' : 'auth.password_show')}
              title={t(showPw ? 'auth.password_hide' : 'auth.password_show')}
              className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-ink-3 transition-colors duration-180 hover:bg-steel hover:text-ink"
            >
              {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>


        <button
          type="submit"
          disabled={busy}
          className="group inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-lime-400 text-sm font-semibold text-forge shadow-[inset_0_-2px_0_rgb(0_0_0/0.2)] transition-colors duration-180 hover:bg-lime-300 disabled:cursor-wait disabled:opacity-70"
        >
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <UserCog className="size-4" aria-hidden="true" />}
          {busy ? t('auth.submitting') : t(`auth.submit_${role}`)}
          {!busy && <ArrowRight className="size-4 transition-transform duration-180 group-hover:translate-x-0.5" aria-hidden="true" />}
        </button>
      </form>

      <AdminContactHelp env={env} role={role} />
    </div>
  );
}

const HELP_TOPICS = [
  { id: 'access', icon: KeyRound },
  { id: 'login', icon: LifeBuoy },
  { id: 'account', icon: UserPlus },
];

/** Salin teks ke clipboard; fallback textarea untuk konteks non-secure. */
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* lanjut ke fallback */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Panel "Bantuan login → Hubungi admin". Tidak pernah menampilkan kredensial akun mana pun:
 * hanya panduan, topik permintaan, dan kontak admin (opsional dari env, default teks netral).
 */
function AdminContactHelp({ env, role }) {
  const { t } = useI18n();
  const uid = useId();
  const contact = useMemo(() => getAdminContact(), []);
  const [topic, setTopic] = useState('login');
  const [copied, setCopied] = useState(null); // 'ok' | 'fail' | null
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const contactName = contact.name || t('auth.help_contact_default_name');
  const account = t(`auth.account_${role}`);
  const subject = t('auth.help_mail_subject', { topic: t(`auth.help_topic_${topic}`), account });
  // Template permintaan — sengaja tanpa email/username/password.
  const body = t('auth.help_mail_body', { topic: t(`auth.help_topic_${topic}`), account, url: window.location.origin });
  const mailto = contact.email ? `mailto:${contact.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;

  const copy = async () => {
    const lines = [subject, '', body];
    if (contact.email || contact.url) lines.push('', `${t('auth.help_contact_to')}: ${[contactName, contact.email, contact.url].filter(Boolean).join(' · ')}`);
    const ok = await copyText(lines.join('\n'));
    setCopied(ok ? 'ok' : 'fail');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(null), 2400);
  };

  const actionBase =
    'inline-flex h-8 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 text-[12px] font-semibold transition-colors duration-180 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400';

  return (
    <details className="group mt-4 rounded-lg bg-panel-2/60 text-[12.5px] text-ink-3 ring-1 ring-line-soft">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2.5 transition-colors duration-180 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400 [&::-webkit-details-marker]:hidden">
        <LifeBuoy className="size-3.5 shrink-0 text-ink-4 group-open:text-lime-300" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-ink-2">{t('auth.help_title')}</span>
          <span className="block truncate text-[11px] text-ink-4">{t('auth.help_subtitle')}</span>
        </span>
        <span className="font-mono text-[10px] text-ink-4 transition-transform duration-180 group-open:rotate-90" aria-hidden="true">›</span>
      </summary>

      <div className="space-y-3 border-t border-line-soft px-3 py-3 leading-relaxed">
        <p>{t('auth.help_intro')}</p>

        {env.unavailable.length > 0 && (
          <p role="note" className="flex gap-2 rounded-md bg-amber-500/10 px-2.5 py-2 text-amber-200 ring-1 ring-amber-500/30">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-400" aria-hidden="true" />
            <span>{t('auth.help_unavailable', { account: env.unavailable.map((r) => t(`auth.account_${r}`)).join(', ') })}</span>
          </p>
        )}

        <fieldset>
          <legend className="mb-1.5 font-mono text-[10px] font-semibold tracking-[0.14em] text-ink-4 uppercase">{t('auth.help_topic_label')}</legend>
          <div className="grid gap-1.5">
            {HELP_TOPICS.map(({ id, icon: Icon }) => {
              const active = topic === id;
              return (
                <label
                  key={id}
                  className={cx(
                    'flex min-w-0 cursor-pointer gap-2.5 rounded-md px-2.5 py-2 ring-1 transition-[background-color,box-shadow] duration-180 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-lime-400',
                    active ? 'bg-steel-2 ring-line-bright shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]' : 'bg-field ring-line hover:bg-panel-2',
                  )}
                >
                  <input type="radio" name={`${uid}-topic`} value={id} checked={active} onChange={() => setTopic(id)} className="sr-only" />
                  <Icon className={cx('mt-0.5 size-3.5 shrink-0', active ? 'text-lime-300' : 'text-ink-4')} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-[12px] leading-tight font-semibold text-ink">{t(`auth.help_topic_${id}`)}</span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-ink-3">{t(`auth.help_topic_${id}_hint`)}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <section aria-labelledby={`${uid}-contact`} className="metal-panel rounded-md bg-field px-3 py-2.5 ring-1 ring-line">
          <h3 id={`${uid}-contact`} className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
            <ShieldCheck className="size-3.5 shrink-0 text-lime-300" aria-hidden="true" />
            <span className="min-w-0 truncate">{contactName}</span>
          </h3>
          <p className="mt-1 text-[11.5px] leading-snug text-ink-3">
            {contact.email || contact.url ? t('auth.help_contact_lead') : t('auth.help_contact_default')}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {mailto && (
              <a href={mailto} className={cx(actionBase, 'bg-lime-400 text-forge shadow-[inset_0_-2px_0_rgb(0_0_0/0.2)] hover:bg-lime-300')}>
                <Mail className="size-3.5 shrink-0" aria-hidden="true" />
                {t('auth.help_contact_email')}
              </a>
            )}
            {contact.url && (
              <a href={contact.url} target="_blank" rel="noopener noreferrer" className={cx(actionBase, 'bg-steel text-ink ring-1 ring-line-strong hover:bg-steel-2')}>
                <MessageSquare className="size-3.5 shrink-0" aria-hidden="true" />
                {t('auth.help_contact_open')}
                <ExternalLink className="size-3 shrink-0 text-ink-4" aria-hidden="true" />
              </a>
            )}
            <button type="button" onClick={copy} className={cx(actionBase, 'bg-steel text-ink ring-1 ring-line-strong hover:bg-steel-2')}>
              {copied === 'ok' ? <Check className="size-3.5 shrink-0 text-lime-300" aria-hidden="true" /> : <Copy className="size-3.5 shrink-0" aria-hidden="true" />}
              {copied === 'ok' ? t('auth.help_copied') : t('auth.help_copy')}
            </button>
          </div>
          <p aria-live="polite" className={cx('text-[11px]', copied ? 'mt-1.5' : 'sr-only', copied === 'fail' ? 'text-amber-300' : 'text-lime-300')}>
            {copied === 'ok' ? t('auth.help_copied_hint') : copied === 'fail' ? t('auth.help_copy_failed') : ''}
          </p>
        </section>

        <p className="flex gap-2 text-ink-4">
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{t('auth.help_note')}</span>
        </p>
      </div>
    </details>
  );
}
