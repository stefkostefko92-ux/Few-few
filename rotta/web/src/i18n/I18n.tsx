import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import type { Locale } from '@/api/schemas';
import { it, type MessageKey } from './it';
import { en } from './en';
import { bg } from './bg';

/** Три езика на офиса (it, en, bg); езикът идва от предпочитанията на сървъра (SPEC инв. 50). */
const DICTS = { it, en, bg } as const;
const TAGS: Record<Locale, string> = { it: 'it-IT', en: 'en-GB', bg: 'bg-BG' };

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

interface I18nValue {
  locale: Locale;
  tag: string;
  t: Translate;
}

const Ctx = createContext<I18nValue | null>(null);

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const t = useCallback<Translate>(
    (key, vars) => {
      const text: string = DICTS[locale][key];
      return vars
        ? text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`))
        : text;
    },
    [locale],
  );
  const value = useMemo(() => ({ locale, tag: TAGS[locale], t }), [locale, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18nValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('I18nProvider missing');
  return v;
}

/** Езикът преди входа: на браузъра, ако е наш, иначе италиански. */
export function browserLocale(): Locale {
  const tag = (navigator.language || 'it').slice(0, 2);
  return tag === 'bg' || tag === 'en' ? tag : 'it';
}
