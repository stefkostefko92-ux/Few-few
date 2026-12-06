import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { Shell } from '@/app/Shell';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Страничното меню е на групи; група без нито една видима страница не се показва. */

afterEach(() => vi.unstubAllGlobals());

function renderShell(me: Me) {
  mockServer({ 'GET /chats': () => ({ status: 200, json: { chats: [] } }) });
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter>
          <Routes>
            <Route path="*" element={<Shell live={false} />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );
  const nav = screen.getByRole('navigation', { name: 'Rotta' });
  return within(nav)
    .getAllByRole('group')
    .map((g) => ({
      name: document.getElementById(g.getAttribute('aria-labelledby') ?? '')?.textContent,
      // Иконата е знак от шрифта (Private Use Area) — тя не е част от името.
      links: within(g)
        .getAllByRole('link')
        .map((a) => (a.textContent ?? '').replace(/[\u{E000}-\u{F8FF}]/gu, '').trim()),
    }));
}

test('the owner sees every page, grouped by what the office does with it', () => {
  const groups = renderShell({ ...(ME as Me), role: 'OWNER' });
  expect(groups).toEqual([
    { name: 'Operativo', links: ['Oggi', 'Piano', 'Commesse', 'Viaggi', 'Mappa'] },
    { name: 'Comunicazioni', links: ['Messaggi', 'Segnalazioni'] },
    { name: 'Anagrafiche', links: ['Autisti', 'Mezzi', 'Clienti'] },
    { name: 'Controlli', links: ['Km', 'Scadenze', 'Manutenzione', 'Tachigrafo'] },
    {
      name: 'Amministrazione',
      links: ['Fatture', 'Margini', 'Tariffe', 'Pallet', 'Carburante e pedaggi', 'Subvettori'],
    },
    { name: 'Account', links: ['Abbonamento', 'Integrazioni', 'Impostazioni'] },
  ]);
});

test('a dispatcher does not see an empty group', () => {
  const groups = renderShell({ ...(ME as Me), role: 'DISPATCHER' });
  expect(groups.map((g) => g.name)).toEqual([
    'Operativo',
    'Comunicazioni',
    'Anagrafiche',
    'Controlli',
    'Amministrazione',
    'Account',
  ]);
  expect(groups.find((g) => g.name === 'Controlli')?.links).toEqual(['Scadenze']);
  // Rates and pallets are the dispatcher's too (SPEC inv. 98, 100); invoices and margins stay MANAGER+.
  expect(groups.find((g) => g.name === 'Amministrazione')?.links).toEqual(['Tariffe', 'Pallet']);
  expect(groups.find((g) => g.name === 'Account')?.links).toEqual(['Impostazioni']);
});

test('the platform admin without a company sees only the account group', () => {
  const groups = renderShell({
    ...(ME as Me),
    company: null,
    companies: [],
    role: null,
    platformAdmin: true,
  });
  expect(groups).toEqual([{ name: 'Account', links: ['Impostazioni', 'Master'] }]);
});
