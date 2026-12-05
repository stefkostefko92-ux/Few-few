import { expect, test } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { Locale } from '@/api/schemas';
import { I18nProvider, useI18n } from '@/i18n/I18n';
import { it } from '@/i18n/it';

/** Брой 1 взима формата за единствено число (`ключ.one`), когато я има; иначе — общата. */
const tFor = (locale: Locale) =>
  renderHook(() => useI18n(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <I18nProvider locale={locale}>{children}</I18nProvider>
    ),
  }).result.current.t;

test('one item reads in the singular in it, en and bg', () => {
  expect(tFor('it')('margin.unpriced', { n: 1 })).toBe(
    '1 viaggio senza prezzo: il suo margine non è calcolato.',
  );
  expect(tFor('it')('margin.unpriced', { n: 2 })).toBe(
    '2 viaggi senza prezzo: il loro margine non è calcolato.',
  );
  expect(tFor('en')('dl.days.overdue', { n: 1 })).toBe('overdue by 1 day');
  expect(tFor('bg')('dl.days.left', { n: 1 })).toBe('след 1 ден');
  expect(tFor('bg')('dl.days.left', { n: 3 })).toBe('след 3 дни');
  expect(tFor('it')('dl.days.today')).toBe('scade oggi');
});

test('every singular form has its general key with the same placeholders', () => {
  const dict = it as Record<string, string>;
  const ones = Object.keys(dict).filter((k) => k.endsWith('.one'));
  expect(ones.length).toBeGreaterThan(10);
  for (const k of ones) {
    const base = dict[k.slice(0, -'.one'.length)];
    expect(base, k).toBeTruthy();
    expect(dict[k], k).toContain('{n}');
    expect(base, k).toContain('{n}');
  }
});
