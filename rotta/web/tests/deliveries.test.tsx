import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Deliveries } from '@/drivers/Deliveries';
import { Drivers } from '@/pages/Drivers';
import type { Me } from '@/api/schemas';
import { todayIso } from '@/lib/format';
import { ME, mockServer, renderWithQuery } from './helpers';

/** A driver's deliveries for the calendar month and the office check that resets the counter (SPEC inv. 78). */
afterEach(() => vi.unstubAllGlobals());

const month = todayIso().slice(0, 7);
const at = (day: string, hhmm: string) =>
  new Date(`${month}-${day}T${hhmm}:00+01:00`).toISOString();
const row = (id: string, name: string, completedAt: string, checked: boolean) => ({
  stopId: id,
  tripId: `t-${id}`,
  reference: `BO-${id}`,
  completedAt,
  name,
  city: 'Bologna',
  outcomeCode: null,
  checked,
});
const monthData = (pending: number) => ({
  month,
  total: 3,
  failedCount: 1,
  pending,
  lastCheckAt: at('01', '18:00'),
  items: [
    row('s3', 'Ceramiche Sassuolo', at('02', '15:10'), false),
    row('s2', 'Logistica Emilia', at('02', '10:05'), false),
    row('s1', 'Bar Centrale', at('01', '09:30'), true),
  ],
  failed: [{ ...row('s4', 'Ferramenta Po', at('02', '11:00'), false), outcomeCode: 'ABSENT' }],
  checks: [{ id: 'c1', checkedAt: at('01', '18:00'), deliveries: 1, by: 'Giulia Bianchi' }],
  truncated: false,
});
const empty = {
  month,
  total: 0,
  failedCount: 0,
  pending: 2,
  lastCheckAt: null,
  items: [],
  failed: [],
  checks: [],
  truncated: false,
};

const open = (role = 'MANAGER') =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={{ ...ME, role } as Me}>
        <Deliveries driver={{ id: 'd1', name: 'Mario Rossi' }} onClose={() => undefined} />
      </SessionProvider>
    </I18nProvider>,
  );

test('the month total counts completed deliveries; failed ones are listed apart; who checked is shown', async () => {
  mockServer({ 'GET /drivers/d1/deliveries': () => ({ status: 200, json: monthData(2) }) });
  open();
  expect(await screen.findByTestId('deliveries-total')).toHaveTextContent('3');
  expect(screen.getByText('Da verificare: 2')).toBeInTheDocument();
  expect(screen.getByText('Logistica Emilia')).toBeInTheDocument();
  expect(screen.getAllByText('da verificare')).toHaveLength(2);
  expect(screen.getByText('verificata')).toBeInTheDocument();
  expect(screen.getByText('Non consegnate: 1 (non contano)')).toBeInTheDocument();
  expect(screen.getByText('Destinatario assente')).toBeInTheDocument();
  expect(screen.getByText('Giulia Bianchi')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Scarica CSV' })).toHaveAttribute(
    'href',
    `/api/v1/drivers/d1/deliveries?month=${month}&format=csv`,
  );
});

test('reset after checking sends the count the office saw; a changed count says so and reloads', async () => {
  const server = mockServer({
    'GET /drivers/d1/deliveries': [
      () => ({ status: 200, json: monthData(2) }),
      () => ({ status: 200, json: monthData(0) }),
      () => ({ status: 200, json: monthData(1) }),
      () => ({ status: 200, json: monthData(2) }),
    ],
    'POST /drivers/d1/delivery-checks': [
      () => ({ status: 201, json: { check: { id: 'c2', deliveries: 2 } } }),
      () => ({ status: 409, json: { error: 'CHECK_CHANGED' } }),
    ],
  });
  open();
  await userEvent.click(await screen.findByRole('button', { name: 'Azzera dopo la verifica' }));
  const dialog = await screen.findByRole('dialog', { name: 'Azzera dopo la verifica' });
  expect(
    within(dialog).getByText(/Hai verificato 2 consegne di Mario Rossi\?/),
  ).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Azzera dopo la verifica' }));
  expect(await screen.findByText('Verifica registrata.')).toBeInTheDocument();
  expect(server.calls.find((c) => c.key === 'POST /drivers/d1/delivery-checks')?.body).toEqual({
    expected: 2,
  });
  expect(await screen.findByText('Da verificare: 0')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Azzera dopo la verifica' })).toBeDisabled();
});

test('a stale count gets the conflict message', async () => {
  mockServer({
    'GET /drivers/d1/deliveries': [
      () => ({ status: 200, json: monthData(1) }),
      () => ({ status: 200, json: monthData(2) }),
    ],
    'POST /drivers/d1/delivery-checks': () => ({ status: 409, json: { error: 'CHECK_CHANGED' } }),
  });
  open();
  await userEvent.click(await screen.findByRole('button', { name: 'Azzera dopo la verifica' }));
  const dialog = await screen.findByRole('dialog', { name: 'Azzera dopo la verifica' });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Azzera dopo la verifica' }));
  expect(
    await screen.findByText(
      'Nel frattempo sono arrivate altre consegne: controlla il nuovo numero e riprova.',
    ),
  ).toBeInTheDocument();
  expect(await screen.findByText('Da verificare: 2')).toBeInTheDocument();
});

test('no future months; the previous month loads', async () => {
  const server = mockServer({
    'GET /drivers/d1/deliveries': [
      () => ({ status: 200, json: monthData(2) }),
      () => ({ status: 200, json: empty }),
    ],
  });
  open();
  expect(await screen.findByTestId('deliveries-total')).toHaveTextContent('3');
  expect(screen.getByRole('button', { name: 'Mese successivo' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Mese precedente' }));
  expect(await screen.findByText('Nessuna consegna in questo mese.')).toBeInTheDocument();
  expect(screen.getByText('Mai verificate')).toBeInTheDocument();
  expect(server.calls.filter((c) => c.key === 'GET /drivers/d1/deliveries')).toHaveLength(2);
});

test('Autisti: only Manager and above see the deliveries button', async () => {
  const drivers = {
    'GET /drivers': () => ({
      status: 200,
      json: {
        drivers: [
          {
            id: 'd1',
            firstName: 'Mario',
            lastName: 'Rossi',
            phone: null,
            locale: 'it',
            active: true,
            account: null,
          },
        ],
      },
    }),
    'GET /vehicle-assignments': () => ({ status: 200, json: { assignments: [] } }),
    'GET /drivers/d1/deliveries': () => ({ status: 200, json: monthData(2) }),
  };
  mockServer(drivers);
  const view = renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={{ ...ME, role: 'DISPATCHER' } as Me}>
        <MemoryRouter>
          <Drivers />
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );
  expect(await screen.findByText('Mario Rossi')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Consegne' })).toBeNull();
  view.unmount();

  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>
        <MemoryRouter>
          <Drivers />
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Consegne' }));
  expect(
    await screen.findByRole('dialog', { name: 'Consegne di Mario Rossi' }),
  ).toBeInTheDocument();
  expect(await screen.findByTestId('deliveries-total')).toHaveTextContent('3');
});
