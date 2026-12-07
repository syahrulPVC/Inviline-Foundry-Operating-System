/**
 * i18n Inviline Foundry OS — ID / EN.
 * Preferensi bahasa disimpan lewat storageService.setPref('lang') sehingga
 * persisten di localStorage dan ikut backup JSON.
 *
 * Pesan sistem dari worker X-Ray disimpan dengan `code` + `params`; teks
 * diterjemahkan saat render (tNote). Data lama tanpa params memakai
 * `message` aslinya sebagai fallback.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import storage from '../services/storageService.js';
import { messages } from './messages.js';

export const LANGS = ['id', 'en'];
const LOCALES = { id: 'id-ID', en: 'en-GB' };

function interpolate(template, params = {}) {
  return template.replace(/\{(\w+)\}/g, (m, k) => (params[k] == null ? m : String(params[k])));
}

export function translate(lang, key, params) {
  const tpl = messages[lang]?.[key] ?? messages.id[key];
  if (tpl == null) return key;
  return interpolate(tpl, params);
}

/** Apakah template butuh params yang tidak tersedia (data lama)? */
function missingParams(template, params = {}) {
  return [...template.matchAll(/\{(\w+)\}/g)].some(([, k]) => params[k] == null);
}

export function makeTranslator(lang) {
  const t = (key, params) => translate(lang, key, params);
  const locale = LOCALES[lang] ?? LOCALES.id;

  /** Catatan X-Ray { level, code, message, params } → teks dalam bahasa aktif. */
  const tNote = (note) => {
    if (!note) return '';
    let key = `xray.${note.code}`;
    let params = { ...(note.params ?? {}) };
    if (/^CHARSET_/.test(note.code)) {
      key = 'xray.CHARSET';
      const group = note.params?.group ?? note.code.replace(/^CHARSET_/, '').toLowerCase();
      params = { ...params, group: t(`coverage.${group}`) };
      const detail = [];
      if (note.params?.missing) detail.push(`MISSING: ${note.params.missing}`);
      if (note.params?.empty) detail.push(`EMPTY: ${note.params.empty}`);
      params.detail = detail.join(' · ');
    } else if (/^FEATURE_\w+_ABSENT$/.test(note.code)) {
      key = 'xray.FEATURE_ABSENT';
      params = { tag: note.params?.tag ?? note.code.replace(/^FEATURE_|_ABSENT$/g, '').toLowerCase() };
    }
    const tpl = messages[lang]?.[key];
    if (!tpl || missingParams(tpl, params)) return note.message ?? note.code;
    return interpolate(tpl, params);
  };

  /** Error (FontParseError / CatalogError / Error biasa) → teks. */
  const tError = (e) => {
    const code = e?.code;
    const tpl = code ? messages[lang]?.[`errors.${code}`] : null;
    if (tpl && !missingParams(tpl, e.params)) return interpolate(tpl, e.params);
    return e?.message ?? String(e);
  };

  const fmtDate = (iso) => {
    if (!iso) return '—';
    const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00`) : new Date(iso);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' });
  };
  const fmtDateTime = (iso) =>
    iso ? new Date(iso).toLocaleString(locale, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
  const fmtMonth = (d) => d.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const weekdays = () => {
    // Senin–Minggu
    const base = new Date(2024, 0, 1); // Senin
    return Array.from({ length: 7 }, (_, i) => new Date(base.getTime() + i * 86400000).toLocaleDateString(locale, { weekday: 'short' }));
  };

  return { lang, locale, t, tNote, tError, fmtDate, fmtDateTime, fmtMonth, weekdays };
}

const I18nCtx = createContext(makeTranslator('id'));

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    const saved = storage.getPref('lang', null);
    if (LANGS.includes(saved)) return saved;
    return typeof navigator !== 'undefined' && /^en/i.test(navigator.language) ? 'en' : 'id';
  });

  // Ikuti perubahan preferensi dari import backup.
  useEffect(
    () =>
      storage.subscribe((entity) => {
        if (entity !== '__prefs') return;
        const saved = storage.getPref('lang', null);
        if (LANGS.includes(saved)) setLangState(saved);
      }),
    [],
  );

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next) => {
    if (!LANGS.includes(next)) return;
    storage.setPref('lang', next);
    setLangState(next);
  }, []);

  const value = useMemo(() => ({ ...makeTranslator(lang), setLang }), [lang, setLang]);
  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>;
}

export const useI18n = () => useContext(I18nCtx);
