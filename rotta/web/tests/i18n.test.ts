import { it as test, expect } from 'vitest';
import { it } from '@/i18n/it';
import { en } from '@/i18n/en';
import { bg } from '@/i18n/bg';

/** Трите езика на офиса: еднакви ключове (и компилаторът го пази), еднакви параметри, без празни низове. */
const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('every key has the same placeholders in it, en and bg', () => {
  for (const [key, text] of Object.entries(it)) {
    for (const [lang, dict] of [
      ['en', en],
      ['bg', bg],
    ] as const) {
      const other = (dict as Record<string, string>)[key];
      expect(other, `${lang}.${key}`).toBeTruthy();
      expect(params(other ?? ''), `${lang}.${key}`).toEqual(params(text));
    }
  }
  expect(Object.keys(en).sort()).toEqual(Object.keys(it).sort());
  expect(Object.keys(bg).sort()).toEqual(Object.keys(it).sort());
});

test('Bulgarian text is in Cyrillic where it is prose', () => {
  expect(bg['login.title']).toMatch(/[Ѐ-ӿ]/);
  expect(bg['board.empty']).toMatch(/[Ѐ-ӿ]/);
});

/**
 * Речникът се сглобява със spread от модулите: ключ в два модула тихо пише върху другия (заглавието на
 * „Presenze“ стана „Incassi“). Всеки ключ живее в точно един модул или в основния файл.
 */
const MODULES = {
  it: import.meta.glob<Record<string, Record<string, string>>>('../src/i18n/*.it.ts', {
    eager: true,
  }),
  en: import.meta.glob<Record<string, Record<string, string>>>('../src/i18n/*.en.ts', {
    eager: true,
  }),
  bg: import.meta.glob<Record<string, Record<string, string>>>('../src/i18n/*.bg.ts', {
    eager: true,
  }),
};
const BASE = import.meta.glob<string>('../src/i18n/{it,en,bg}.ts', {
  eager: true,
  query: '?raw',
  import: 'default',
});

test('no key is defined in two dictionary modules', () => {
  for (const lang of ['it', 'en', 'bg'] as const) {
    const owners = new Map<string, string[]>();
    const add = (key: string, file: string) => owners.set(key, [...(owners.get(key) ?? []), file]);
    for (const [file, mod] of Object.entries(MODULES[lang])) {
      for (const dict of Object.values(mod)) for (const key of Object.keys(dict)) add(key, file);
    }
    const base = BASE[`../src/i18n/${lang}.ts`] ?? '';
    for (const m of base.matchAll(/^\s+'([\w.-]+)':/gm)) add(m[1]!, `${lang}.ts`);
    const twice = [...owners].filter(([, files]) => files.length > 1);
    expect(twice, lang).toEqual([]);
  }
});
