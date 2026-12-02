import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Assignments } from '@/fleet/Assignments';
import type { Me } from '@/api/schemas';
import { addDays, todayIso } from '@/lib/format';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Vehicles assigned to drivers with history (SPEC inv. 77). */
afterEach(() => vi.unstubAllGlobals());

const today = todayIso();
const driver = (id: string, firstName: string) => ({
  id,
  firstName,
  lastName: 'Rossi',
  phone: null,
  locale: 'it',
  active: true,
  hasDevice: false,
  account: null,
});

test('a vehicle is assigned from a date; an ongoing assignment is ended, not deleted', async () => {
  const server = mockServer({
    'GET /vehicles/v1/assignments': () => ({
      status: 200,
      json: {
        assignments: [
          {
            id: 'a1',
            fromDate: addDays(today, -30),
            toDate: null,
            note: null,
            vehicle: { id: 'v1', plate: 'FX391EY' },
            driver: { id: 'd1', firstName: 'Mario', lastName: 'Rossi' },
          },
        ],
      },
    }),
    'GET /drivers': () => ({
      status: 200,
      json: { drivers: [driver('d1', 'Mario'), driver('d2', 'Luca')] },
    }),
    'POST /vehicles/v1/assignments': () => ({
      status: 409,
      json: { error: 'ASSIGNMENT_OVERLAP' },
    }),
    'PATCH /vehicle-assignments/a1': () => ({
      status: 200,
      json: {
        assignment: {
          id: 'a1',
          fromDate: addDays(today, -30),
          toDate: addDays(today, -1),
          note: null,
          vehicle: { id: 'v1', plate: 'FX391EY' },
          driver: { id: 'd1', firstName: 'Mario', lastName: 'Rossi' },
        },
      },
    }),
  });
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={{ ...ME, role: 'DISPATCHER' } as Me}>
        <Assignments vehicle={{ id: 'v1', plate: 'FX391EY' }} onClose={() => undefined} />
      </SessionProvider>
    </I18nProvider>,
  );
  expect(await screen.findByText('in corso')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Rimuovi/ })).toBeNull();
  await userEvent.selectOptions(await screen.findByLabelText('Autista'), 'd2');
  await userEvent.click(screen.getByRole('button', { name: 'Assegna' }));
  expect(
    await screen.findByText('Questo autista ha già questo mezzo in quelle date.'),
  ).toBeInTheDocument();
  expect(server.calls.find((c) => c.key === 'POST /vehicles/v1/assignments')?.body).toEqual({
    driverId: 'd2',
    fromDate: today,
    toDate: null,
    note: null,
  });
  await userEvent.click(screen.getByRole('button', { name: 'Termina ieri' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'PATCH /vehicle-assignments/a1')?.body).toEqual({
      toDate: addDays(today, -1),
    }),
  );
});
