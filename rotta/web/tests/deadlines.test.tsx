import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Deadlines } from '@/pages/Deadlines';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Сроковете в уеба (SPEC инв. 68). */
afterEach(() => vi.unstubAllGlobals());

const MANAGER = ME as Me;
const DISPATCHER = { ...ME, role: 'DISPATCHER' } as Me;
const item = (o: object) => ({
  id: 'd1',
  kind: 'REVISIONE',
  label: null,
  dueOn: '2026-12-20',
  daysLeft: 18,
  repeatDays: null,
  subject: { type: 'VEHICLE', label: 'AB123CD', active: true },
  ...o,
});
const page = (me: Me) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <Deadlines />
      </SessionProvider>
    </I18nProvider>,
  );

test('grouped by urgency; “Done” only for repeating ones; dispatchers only read', async () => {
  const server = mockServer({
    'GET /deadlines': () => ({
      status: 200,
      json: {
        items: [
          item({
            id: 'd0',
            kind: 'TACHIGRAFO_SCARICO_CARTA',
            daysLeft: -3,
            repeatDays: 28,
            subject: { type: 'DRIVER', label: 'Mario Rossi', active: true },
          }),
          item({}),
          item({ id: 'd2', kind: 'ASSICURAZIONE', daysLeft: 200, dueOn: '2027-06-20' }),
        ],
      },
    }),
    'POST /deadlines/d0/done': () => ({ status: 200, json: { dueOn: '2026-12-30' } }),
  });
  page(MANAGER);
  const overdue = (await screen.findByRole('heading', { name: 'Scadute' })).closest('section')!;
  expect(overdue).toHaveTextContent('Scarico dati carta tachigrafica');
  expect(overdue).toHaveTextContent('scaduta da 3 giorni');
  expect(
    screen.getByRole('heading', { name: 'Entro 30 giorni' }).closest('section'),
  ).toHaveTextContent('tra 18 giorni');
  expect(screen.getAllByRole('button', { name: /Fatto/ })).toHaveLength(1);
  await userEvent.click(within(overdue).getByRole('button', { name: /Fatto/ }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'POST /deadlines/d0/done')).toBe(true),
  );
});

test('a dispatcher sees the list without editing', async () => {
  mockServer({ 'GET /deadlines': () => ({ status: 200, json: { items: [item({})] } }) });
  page(DISPATCHER);
  expect(await screen.findByText('Revisione')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Nuova scadenza/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Elimina/ })).not.toBeInTheDocument();
});

test('a new deadline: the type list follows the subject, tachograph downloads repeat by themselves', async () => {
  const server = mockServer({
    'GET /deadlines': () => ({ status: 200, json: { items: [] } }),
    'GET /vehicles': () => ({ status: 200, json: { items: [] } }),
    'GET /trailers': () => ({ status: 200, json: { items: [] } }),
    'GET /drivers': () => ({
      status: 200,
      json: {
        drivers: [
          {
            id: 'dr1',
            firstName: 'Mario',
            lastName: 'Rossi',
            phone: null,
            locale: 'it',
            active: true,
            devices: [],
            account: null,
          },
        ],
      },
    }),
    'POST /deadlines': () => ({ status: 201, json: { item: { id: 'x' } } }),
  });
  page(MANAGER);
  expect(await screen.findByText(/Rotta ti avvisa per email/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /Nuova scadenza/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Nuova scadenza' });
  await userEvent.click(within(dialog).getByRole('radio', { name: 'Autisti' }));
  await userEvent.selectOptions(within(dialog).getByLabelText('Mezzo, rimorchio o autista'), 'dr1');
  await userEvent.selectOptions(within(dialog).getByLabelText('Tipo'), 'TACHIGRAFO_SCARICO_CARTA');
  expect(within(dialog).getByLabelText('Si ripete ogni (giorni)')).toHaveValue('28');
  await userEvent.click(within(dialog).getByRole('button', { name: /Nuova scadenza/ }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /deadlines')?.body).toMatchObject({
      kind: 'TACHIGRAFO_SCARICO_CARTA',
      driverId: 'dr1',
      repeatDays: 28,
    }),
  );
});
