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
