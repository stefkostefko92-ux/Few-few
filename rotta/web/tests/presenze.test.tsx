import { expect, test } from 'vitest';
import { screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { Shell } from '@/app/Shell';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import type { Me } from '@/api/schemas';
import { mockServer, renderWithQuery } from './helpers';
import { GRID_NOV, base, on, renderPage, toNovember, useFrozenClock } from './presenze-fixture';

/**
 * Presenze (SPEC инв. 91): менюто, решетката, затварянето на месеца и файловете за консултанта. Поправката на
 * отметка, часовете при други работодатели и ролите само за четене са в `presenze-office.test.tsx`.
 */

useFrozenClock();

test('the menu shows Presenze when the module is on; the consultant sees only Presenze and settings', () => {
  const groupsOf = () =>
    within(screen.getByRole('navigation', { name: 'Rotta' }))
      .getAllByRole('group')
      .map((g) => ({
        name: document.getElementById(g.getAttribute('aria-labelledby') ?? '')?.textContent,
        links: within(g)
          .getAllByRole('link')
          .map((a) => (a.textContent ?? '').replace(/[\u{E000}-\u{F8FF}]/gu, '').trim()),
      }));
  const shell = (me: Me) =>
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

  mockServer({ 'GET /chats': () => ({ status: 200, json: { chats: [] } }) });
  const owner = shell(on('OWNER'));
  expect(groupsOf().find((g) => g.name === 'Amministrazione')?.links).toEqual([
    'Fatture',
    'Margini',
    'Tariffe',
    'Pallet',
    'Carburante e pedaggi',
    'Subvettori',
    'Presenze',
  ]);
  owner.unmount();

  const { calls } = mockServer({});
  shell(on('PAYROLL'));
  expect(groupsOf()).toEqual([
    { name: 'Amministrazione', links: ['Presenze'] },
    { name: 'Account', links: ['Impostazioni'] },
  ]);
  // Без чат, лого и сигнали: сървърът би върнал 403 (payrollScope).
  expect(calls).toEqual([]);
});

test('the grid shows hours by day with source and flags; the admin closes a finished month', async () => {
  const { calls } = base({
    'POST /payroll/months/2026-11/close': () => ({
      status: 200,
      json: { month: '2026-11', closed: 1, skipped: 1 },
    }),
  });
  renderPage(on('ADMIN'));
  expect(await screen.findByText('Nessun autista con ore in questo mese.')).toBeInTheDocument();
  const user = await toNovember();

  const cell = screen.getByTitle('Tachigrafo');
  expect(cell).toHaveTextContent('8:30');
  expect(within(cell).getByLabelText('1 segnalazione')).toBeInTheDocument();
  expect(screen.getByText(/entro il 31 dicembre 2026/)).toBeInTheDocument();
  // Един служител е още отворен — файловете за консултанта не се предлагат (сървърът би дал 409).
  expect(screen.queryByRole('link', { name: /CSV per il consulente/ })).toBeNull();
  expect(
    screen.getByText('CSV ed Excel si scaricano quando il mese è chiuso per tutti i dipendenti.'),
  ).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Chiudi il mese' }));
  const dialog = await screen.findByRole('dialog', { name: 'Chiudere novembre 2026?' });
  // Сигналите на отворения служител: 1 за месеца + 1 в деня.
  expect(
    within(dialog).getByText(
      'Nel mese ci sono 2 segnalazioni indicative: controllale prima di chiudere.',
    ),
  ).toBeInTheDocument();
  const confirm = within(dialog).getByRole('button', { name: 'Chiudi il mese' });
  expect(confirm, 'only after an explicit check').toBeDisabled();
  await user.click(within(dialog).getByRole('checkbox', { name: /Ho controllato le ore/ }));
  await user.click(confirm);
  expect(await screen.findByText('Mese chiuso per 1 autista.')).toBeInTheDocument();
  expect(calls.some((c) => c.key === 'POST /payroll/months/2026-11/close')).toBe(true);
});

test('the files for the consultant appear once every employee’s month is closed', async () => {
  const closedAll = {
    ...GRID_NOV,
    drivers: GRID_NOV.drivers.map((d) => ({ ...d, status: 'CLOSED', version: 1 })),
  };
  base({ 'GET /payroll/months/2026-11': () => ({ status: 200, json: closedAll }) });
  renderPage(on('MANAGER'));
  await toNovember();
  expect(screen.getByRole('link', { name: /CSV per il consulente/ })).toHaveAttribute(
    'href',
    '/api/v1/payroll/months/2026-11/export.csv',
  );
  expect(screen.getByRole('link', { name: /Excel/ })).toHaveAttribute(
    'href',
    '/api/v1/payroll/months/2026-11/export.xlsx',
  );
  expect(screen.queryByRole('button', { name: 'Chiudi il mese' })).toBeNull();
});
