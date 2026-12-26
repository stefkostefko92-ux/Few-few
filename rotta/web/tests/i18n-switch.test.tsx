import { afterEach, expect, test, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Locale } from '@/api/schemas';
import { I18nProvider, useI18n } from '@/i18n/I18n';

/**
 * A new language loads behind the page: what the office typed stays (the tree is not unmounted while the
 * dictionary comes). A dictionary that cannot load falls back to Italian, and so do the document language and the
 * number format (WCAG 3.1.1).
 */
vi.mock('@/i18n/bg', () => {
  throw new Error('chunk gone after a deploy');
});
afterEach(() => {
  document.documentElement.lang = '';
});

function Form() {
  const { t, tag } = useI18n();
  const [v, setV] = useState('');
  return (
    <>
      <label>
        {t('common.retry')}
        <input value={v} onChange={(e) => setV(e.target.value)} />
      </label>
      <output>{tag}</output>
    </>
  );
}

const at = (locale: Locale) => (
  <I18nProvider locale={locale}>
    <Form />
  </I18nProvider>
);

test('switching the language keeps what was typed while the new dictionary loads', async () => {
  const view = render(at('it'));
  await userEvent.type(screen.getByLabelText('Riprova'), 'Via Emilia 12');
  view.rerender(at('en'));
  expect(screen.getByRole('textbox')).toHaveValue('Via Emilia 12');
  expect(await screen.findByLabelText('Try again')).toHaveValue('Via Emilia 12');
  await waitFor(() => expect(document.documentElement.lang).toBe('en'));
});

test('a dictionary that cannot load falls back to Italian, with the Italian language and format', async () => {
  render(at('bg'));
  expect(await screen.findByLabelText('Riprova')).toBeInTheDocument();
  await waitFor(() => expect(document.documentElement.lang).toBe('it'));
  expect(screen.getByText('it-IT')).toBeInTheDocument();
});
