import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Locale } from '@/api/schemas';
import { it, type MessageKey, type Messages } from './it';

/**
 * Три езика на офиса (it, en, bg); езикът идва от предпочитанията на сървъра (SPEC инв. 50). Италианският е в
 * основния файл, английският и българският се теглят само при нужда — италианският офис не сваля другите два.
 */
const LOADERS: Record<Exclude<Locale, 'it'>, () => Promise<Messages>> = {
  en: () => import('./en').then((m) => m.en),
  bg: () => import('./bg').then((m) => m.bg),
};
/** Речникът и езикът, на който е — при неуспешно теглене това е италианският, не поисканият. */
interface Dict {
  locale: Locale;
  messages: Messages;
}
const ITALIAN: Dict = { locale: 'it', messages: it };
const loaded = new Map<Locale, Dict>([['it', ITALIAN]]);

/**
 * Речникът на езика. Докато новият се тегли, остава последният показан: страницата не се демонтира и въведеното не
 * се губи; празен екран има само при първото зареждане. Неуспешно теглене (напр. стар файл след нова версия) →
 * италиански.
 */
function useDict(locale: Locale): Dict | null {
  const [, setReady] = useState(0);
  const [failed, setFailed] = useState<Locale | null>(null);
  const now = loaded.get(locale) ?? (failed === locale ? ITALIAN : null);
  const [shown, setShown] = useState(now);
  if (now && now !== shown) setShown(now);
  useEffect(() => {
    if (now || locale === 'it') return;
    let alive = true;
    LOADERS[locale]()
      .then((messages) => {
        loaded.set(locale, { locale, messages });
        if (alive) setReady((n) => n + 1);
      })
      .catch(() => {
        if (alive) setFailed(locale);
      });
    return () => {
      alive = false;
    };
  }, [locale, now]);
  return now ?? shown;
}

const TAGS: Record<Locale, string> = { it: 'it-IT', en: 'en-GB', bg: 'bg-BG' };

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

interface I18nValue {
  locale: Locale;
  tag: string;
  t: Translate;
}

const Ctx = createContext<I18nValue | null>(null);

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const dict = useDict(locale);
  const messages = dict?.messages;
  // Езикът на текста на екрана: докато новият се тегли или ако не е дошъл — този на показания речник.
  const shown = dict?.locale ?? locale;
  const t = useCallback<Translate>(
    (key, vars) => {
      // Брой 1 взима формата за единствено число, когато я има (`ключ.one`) — „1 giorno“, не „1 giorni“.
      const dict: Record<string, string> = messages ?? it;
      const text = (vars?.n === 1 ? dict[`${key}.one`] : undefined) ?? dict[key] ?? key;
      return vars
        ? text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`))
        : text;
    },
    [messages],
  );
  const value = useMemo(() => ({ locale, tag: TAGS[shown], t }), [locale, shown, t]);
  // Езикът на документа следва текста на екрана: екранен четец, превод и сричкопренасяне (WCAG 3.1.1).
  useEffect(() => {
    document.documentElement.lang = shown;
  }, [shown]);
  if (!messages) return <div className="grid min-h-dvh place-items-center text-ink-3">Rotta</div>;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18nValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('I18nProvider missing');
  return v;
}

const LOCALES: readonly Locale[] = ['it', 'en', 'bg'];
const asLocale = (v: string | null | undefined): Locale | null =>
  LOCALES.find((l) => l === v) ?? null;

/**
 * Езикът преди входа: от адреса (`?lang=` — публичната страница го подава във „Вход“), после от
 * браузъра, иначе италиански. Без localStorage (SPEC инв. 50): преди входа няма запазено предпочитание.
 */
export function entryLocale(): Locale {
  return (
    asLocale(new URLSearchParams(window.location.search).get('lang')) ??
    asLocale((navigator.language || 'it').slice(0, 2)) ??
    'it'
  );
}

const SwitchCtx = createContext<((l: Locale) => void) | null>(null);

/** Езикът на страниците без сесия (вход, покана); превключвателят пише само в адреса. */
export function EntryI18n({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(entryLocale);
  const choose = useCallback((l: Locale) => {
    const url = new URL(window.location.href);
    url.searchParams.set('lang', l);
    window.history.replaceState(window.history.state, '', url);
    setLocale(l);
  }, []);
  return (
    <SwitchCtx.Provider value={choose}>
      <I18nProvider locale={locale}>{children}</I18nProvider>
    </SwitchCtx.Provider>
  );
}

/** IT · EN · BG на страниците без сесия; със сесия езикът е в „Impostazioni“ и не се показва тук. */
export function LocaleSwitch() {
  const choose = useContext(SwitchCtx);
  const { locale, t } = useI18n();
  if (!choose) return null;
  return (
    <div role="group" aria-label={t('login.language')} className="flex gap-1">
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={l === locale}
          onClick={() => choose(l)}
          className={`rounded-full px-2.5 py-1 text-sm font-semibold ${
            l === locale ? 'bg-ink text-panel' : 'text-ink-2 hover:text-ink'
          }`}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
