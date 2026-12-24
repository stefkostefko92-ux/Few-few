import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { MemoryRouter } from 'react-router';
import { Assignments } from '@/fleet/Assignments';
import { Drivers } from '@/pages/Drivers';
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

test('a vehicle is assigned from a date; an ongoing assignment ends early on a chosen last day, not deleted', async () => {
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
  expect(screen.queryByRole('button', { name: 'Elimina' })).toBeNull();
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
  await userEvent.click(screen.getByRole('button', { name: 'Termina' }));
  const lastDay = screen.getByLabelText('Ultimo giorno');
  expect(lastDay).toHaveValue(today);
  expect(lastDay).toHaveAttribute('min', addDays(today, -30));
  await userEvent.clear(lastDay);
  await userEvent.type(lastDay, addDays(today, -1));
  await userEvent.click(screen.getByRole('button', { name: 'Conferma' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'PATCH /vehicle-assignments/a1')?.body).toEqual({
      toDate: addDays(today, -1),
    }),
  );
});

test('an assignment with a set end can end earlier; one that starts today is deleted, not ended', async () => {
  const row = (id: string, fromDate: string, toDate: string | null) => ({
    id,
    fromDate,
    toDate,
    note: null,
    vehicle: { id: 'v1', plate: 'FX391EY' },
    driver: { id: 'd1', firstName: 'Mario', lastName: 'Rossi' },
  });
  const server = mockServer({
    'GET /vehicles/v1/assignments': () => ({
      status: 200,
      json: {
        assignments: [
          row('a2', today, addDays(today, 10)),
          row('a1', addDays(today, -5), addDays(today, 20)),
        ],
      },
    }),
    'GET /drivers': () => ({ status: 200, json: { drivers: [driver('d1', 'Mario')] } }),
    'DELETE /vehicle-assignments/a2': () => ({ status: 200, json: { ok: true } }),
  });
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={{ ...ME, role: 'DISPATCHER' } as Me}>
        <Assignments vehicle={{ id: 'v1', plate: 'FX391EY' }} onClose={() => undefined} />
      </SessionProvider>
    </I18nProvider>,
  );
  const items = await screen.findAllByRole('listitem');
  expect(items).toHaveLength(2);
  // Started 5 days ago, ends in 20: closes early, the last day cannot pass the current end.
  await userEvent.click(within(items[1]!).getByRole('button', { name: 'Termina' }));
  expect(within(items[1]!).getByLabelText('Ultimo giorno')).toHaveAttribute(
    'max',
    addDays(today, 20),
  );
  expect(within(items[1]!).queryByRole('button', { name: 'Elimina' })).toBeNull();
  // Starts today (set by mistake): deleted, not ended.
  expect(within(items[0]!).queryByRole('button', { name: 'Termina' })).toBeNull();
  await userEvent.click(within(items[0]!).getByRole('button', { name: 'Elimina' }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'DELETE /vehicle-assignments/a2')).toBe(true),
  );
});

test('from Autisti, the plate on a driver opens that vehicle’s assignments', async () => {
  mockServer({
    'GET /drivers': () => ({ status: 200, json: { drivers: [driver('d1', 'Mario')] } }),
    'GET /vehicle-assignments': () => ({
      status: 200,
      json: {
        assignments: [
          {
            id: 'a1',
            driverId: 'd1',
            vehicleId: 'v1',
            plate: 'FX391EY',
            fromDate: today,
            toDate: null,
          },
        ],
      },
    }),
    'GET /vehicles/v1/assignments': () => ({ status: 200, json: { assignments: [] } }),
  });
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={{ ...ME, role: 'DISPATCHER' } as Me}>
        <MemoryRouter>
          <Drivers />
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Autisti del mezzo FX391EY' }));
  expect(
    await screen.findByRole('dialog', { name: 'Autisti del mezzo FX391EY' }),
  ).toBeInTheDocument();
});
