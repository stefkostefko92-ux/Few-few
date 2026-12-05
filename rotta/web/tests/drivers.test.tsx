import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Drivers } from '@/pages/Drivers';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const page = (me: Me = ME as Me) => (
  <I18nProvider locale="it">
    <SessionProvider me={me}>
      <MemoryRouter>
        <Drivers />
      </MemoryRouter>
    </SessionProvider>
  </I18nProvider>
);

test('a new driver with email: the temporary password is shown once, then gone', async () => {
  let created = false;
  const { calls } = mockServer({
    'GET /drivers': () => ({
      status: 200,
      json: {
        drivers: created
          ? [
              {
                id: 'd1',
                firstName: 'Luca',
                lastName: 'Verdi',
                phone: null,
                locale: 'it',
                active: true,
                account: { email: 'luca@trasporti.it', mustChangePassword: true, locked: false },
              },
            ]
          : [],
      },
    }),
    'POST /drivers': () => {
      created = true;
      return {
        status: 201,
        json: {
          driver: {
            id: 'd1',
            firstName: 'Luca',
            lastName: 'Verdi',
            phone: null,
            locale: 'it',
            active: true,
          },
          account: { email: 'luca@trasporti.it', tempPassword: 'k7qm-2hxp-9rtw-4fjd' },
        },
      };
    },
  });
  const user = userEvent.setup();
  renderWithQuery(page());
  await user.click(await screen.findByRole('button', { name: 'Nuovo autista' }));
  await user.type(screen.getByLabelText('Nome'), 'Luca');
  await user.type(screen.getByLabelText('Cognome'), 'Verdi');
  await user.type(screen.getByLabelText(/Email per l'accesso/), 'luca@trasporti.it');
  await user.click(screen.getByRole('button', { name: 'Salva' }));

  const dialog = await screen.findByRole('dialog', { name: 'Password temporanea' });
  expect(within(dialog).getByTestId('temp-password')).toHaveTextContent('k7qm-2hxp-9rtw-4fjd');
  expect(calls.find((c) => c.key === 'POST /drivers')?.body).toMatchObject({
    email: 'luca@trasporti.it',
  });
  await user.click(screen.getByRole('button', { name: 'Fatto' }));
  expect(screen.queryByText('k7qm-2hxp-9rtw-4fjd')).not.toBeInTheDocument();
  const row = await screen.findByText('Luca Verdi');
  expect(within(row.closest('li')!).getByText('Deve cambiare la password')).toBeInTheDocument();
});

test('a dispatcher sees the QR button but cannot create or reset accounts', async () => {
  mockServer({
    'GET /drivers': () => ({
      status: 200,
      json: {
        drivers: [
          {
            id: 'd1',
            firstName: 'Ana',
            lastName: 'Pop',
            phone: '+39 333',
            locale: 'ro',
            active: true,
            account: null,
          },
        ],
      },
    }),
  });
  renderWithQuery(page({ ...(ME as Me), role: 'DISPATCHER' }));
  expect(await screen.findByRole('button', { name: 'Codice QR' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Nuovo autista' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Crea accesso' })).not.toBeInTheDocument();
});

const LUCA = {
  id: 'd1',
  firstName: 'Luca',
  lastName: 'Verdi',
  phone: '333 1234567',
  locale: 'ro',
  active: true,
  account: null,
};

test('M24: the profile is edited with PATCH and the language shows by name', async () => {
  const { calls } = mockServer({
    'GET /drivers': () => ({ status: 200, json: { drivers: [LUCA] } }),
    'GET /vehicle-assignments': () => ({ status: 200, json: { assignments: [] } }),
    'PATCH /drivers/d1': () => ({ status: 200, json: { driver: { id: 'd1' } } }),
  });
  const user = userEvent.setup();
  renderWithQuery(page());
  const row = (await screen.findByText('Luca Verdi')).closest('li')!;
  expect(within(row).getByText('Română')).toBeInTheDocument();
  await user.click(within(row).getByRole('button', { name: 'Modifica' }));
  const dialog = await screen.findByRole('dialog', { name: 'Modifica autista' });
  expect(within(dialog).queryByLabelText(/Email/)).not.toBeInTheDocument();
  const phone = within(dialog).getByLabelText('Telefono');
  expect(phone).toHaveAttribute('maxLength', '32');
  await user.clear(phone);
  await user.click(within(dialog).getByRole('button', { name: 'Salva' }));
  await vi.waitFor(() =>
    expect(calls.find((c) => c.key === 'PATCH /drivers/d1')?.body).toEqual({
      firstName: 'Luca',
      lastName: 'Verdi',
      phone: null,
      locale: 'ro',
    }),
  );
});

test('M24: the plan limit says what to do, not "something went wrong"', async () => {
  mockServer({
    'GET /drivers': () => ({ status: 200, json: { drivers: [] } }),
    'GET /vehicle-assignments': () => ({ status: 200, json: { assignments: [] } }),
    'POST /drivers': () => ({ status: 409, json: { error: 'DRIVER_LIMIT' } }),
  });
  const user = userEvent.setup();
  renderWithQuery(page());
  await user.click(await screen.findByRole('button', { name: 'Nuovo autista' }));
  await user.type(screen.getByLabelText('Nome'), 'Anna');
  await user.type(screen.getByLabelText('Cognome'), 'Neri');
  await user.click(screen.getByRole('button', { name: 'Salva' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('numero di autisti del tuo piano');
});

test('M24: a failed list load is an alert, not an empty page', async () => {
  mockServer({
    'GET /drivers': () => ({ status: 500, json: { error: 'INTERNAL' } }),
    'GET /vehicle-assignments': () => ({ status: 200, json: { assignments: [] } }),
  });
  renderWithQuery(page());
  expect(await screen.findByRole('alert')).toHaveTextContent('Qualcosa non ha funzionato');
});
