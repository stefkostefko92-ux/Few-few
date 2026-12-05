import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Maintenance } from '@/pages/Maintenance';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** The maintenance log in the office (SPEC inv. 94). */
afterEach(() => vi.unstubAllGlobals());

const V1 = '7d0e8a52-3f4b-4c6e-9a1d-2b5c8e7f0a13';
const R1 = '5b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d';
const record = (o: object) => ({
  id: 'm1',
  kind: 'TAGLIANDO',
  performedOn: '2026-12-02',
  description: 'Tagliando 30.000 km',
  workshop: 'Officina Rossi',
  costCents: 48_000,
  odometerKm: 182_400,
  reportId: null,
  subject: { type: 'VEHICLE', id: V1, plate: 'AB123CD' },
  photos: ['p1'],
  createdAt: '2026-12-02T10:00:00.000Z',
  ...o,
});
const fleet = {
  'GET /vehicles': () => ({
    status: 200,
    json: { items: [{ id: V1, plate: 'AB123CD', description: null, active: true }] },
  }),
  'GET /trailers': () => ({
    status: 200,
    json: { items: [{ id: R1, plate: 'XA111BB', description: null, active: true }] },
  }),
};
const page = (state?: object) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>
        <MemoryRouter initialEntries={[{ pathname: '/manutenzione', state }]}>
          <Maintenance />
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

test('the log lists each intervention with the vehicle, the cost and its photos', async () => {
  mockServer({
    ...fleet,
    'GET /maintenance': () => ({
      status: 200,
      json: {
        items: [
          record({}),
          record({
            id: 'm2',
            kind: 'GOMME',
            performedOn: '2026-11-28',
            description: 'Due pneumatici asse 2',
            workshop: null,
            costCents: null,
            odometerKm: null,
            subject: { type: 'TRAILER', id: R1, plate: 'XA111BB' },
            photos: [],
          }),
        ],
        truncated: false,
      },
    }),
  });
  page();
  const first = (await screen.findByText('Tagliando 30.000 km')).closest('li')!;
  expect(first).toHaveTextContent('AB123CD');
  expect(first).toHaveTextContent('Officina Rossi');
  expect(first).toHaveTextContent('480,00');
  expect(first).toHaveTextContent('182.400 km');
  expect(within(first).getByRole('img')).toHaveAttribute('src', '/api/v1/maintenance/m1/photos/p1');
  const second = screen.getByText('Due pneumatici asse 2').closest('li')!;
  expect(second).toHaveTextContent('Pneumatici');
  expect(second).toHaveTextContent('XA111BB');
  await userEvent.type(screen.getByRole('searchbox'), 'XA111');
  expect(screen.queryByText('Tagliando 30.000 km')).not.toBeInTheDocument();
});

test('a new intervention: whole cents, km only for a vehicle, no future date', async () => {
  const server = mockServer({
    ...fleet,
    'GET /maintenance': () => ({ status: 200, json: { items: [], truncated: false } }),
    'POST /maintenance': () => ({ status: 201, json: { item: record({ id: 'm9' }) } }),
  });
  page();
  await userEvent.click(await screen.findByRole('button', { name: /Nuovo intervento/ }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(within(dialog).getByRole('radio', { name: 'Rimorchio' }));
  expect(within(dialog).queryByLabelText(/Km sul cruscotto/)).not.toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('radio', { name: 'Motrice' }));
  await userEvent.selectOptions(within(dialog).getByLabelText('Mezzo'), V1);
  await userEvent.selectOptions(within(dialog).getByLabelText('Tipo'), 'FRENI');
  expect(within(dialog).getByLabelText('Data dell’intervento')).toHaveAttribute('max');
  await userEvent.type(within(dialog).getByLabelText('Descrizione'), 'Pastiglie anteriori');
  expect(within(dialog).getByText(/né chi ha causato un danno/)).toBeInTheDocument();
  await userEvent.type(within(dialog).getByLabelText(/Costo/), '230,50');
  await userEvent.type(within(dialog).getByLabelText(/Km sul cruscotto/), '182400');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Salva intervento' }));
  await vi.waitFor(() => {
    const body = server.calls.find((c) => c.key === 'POST /maintenance')?.body as Record<
      string,
      unknown
    >;
    expect(body).toMatchObject({
      vehicleId: V1,
      kind: 'FRENI',
      description: 'Pastiglie anteriori',
      costCents: 23_050,
      odometerKm: 182_400,
      workshop: null,
    });
    expect(body).not.toHaveProperty('trailerId');
  });
});

test('from a driver report the vehicle, the date and the report are already filled in', async () => {
  const server = mockServer({
    ...fleet,
    'GET /maintenance': () => ({ status: 200, json: { items: [], truncated: false } }),
    'POST /maintenance': () => ({ status: 201, json: { item: record({ id: 'm9' }) } }),
  });
  page({
    fromReport: { reportId: 'r2', vehicleId: V1, date: '2026-12-03', text: 'Freni: rumore' },
  });
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByLabelText('Mezzo')).toHaveValue(V1);
  expect(within(dialog).getByLabelText('Tipo')).toHaveValue('RIPARAZIONE');
  expect(within(dialog).getByLabelText('Descrizione')).toHaveValue('Freni: rumore');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Salva intervento' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /maintenance')?.body).toMatchObject({
      reportId: 'r2',
      performedOn: '2026-12-03',
    }),
  );
});

test('editing keeps the vehicle; photos are added and removed; the record is deleted with a confirmation', async () => {
  const server = mockServer({
    ...fleet,
    'GET /maintenance': () => ({ status: 200, json: { items: [record({})], truncated: false } }),
    'PATCH /maintenance/m1': () => ({ status: 200, json: { ok: true } }),
    'POST /maintenance/m1/photos': () => ({ status: 201, json: { id: 'p2' } }),
    'DELETE /maintenance/m1/photos/p1': () => ({ status: 200, json: { ok: true } }),
    'DELETE /maintenance/m1': () => ({ status: 200, json: { ok: true } }),
  });
  page();
  const row = (await screen.findByText('Tagliando 30.000 km')).closest('li')!;
  await userEvent.click(within(row).getByRole('button', { name: 'Modifica' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).queryByRole('radio', { name: 'Rimorchio' })).not.toBeInTheDocument();
  const cost = within(dialog).getByLabelText(/Costo/);
  await userEvent.clear(cost);
  await userEvent.type(cost, '510');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Salva intervento' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'PATCH /maintenance/m1')?.body).toMatchObject({
      costCents: 51_000,
    }),
  );
  await userEvent.click(within(row).getByRole('button', { name: 'Modifica' }));
  const again = await screen.findByRole('dialog');
  const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'freni.jpg', { type: 'image/jpeg' });
  expect(
    within(again).getByText(/niente volti, targhe di altri veicoli o documenti/),
  ).toBeInTheDocument();
  await userEvent.upload(within(again).getByLabelText(/Aggiungi foto/), file);
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'POST /maintenance/m1/photos')).toBe(true),
  );
  await userEvent.click(within(again).getByRole('button', { name: /Elimina la foto 1/ }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'DELETE /maintenance/m1/photos/p1')).toBe(true),
  );
  await userEvent.click(within(again).getByRole('button', { name: 'Chiudi' }));
  await userEvent.click(within(row).getByRole('button', { name: 'Elimina' }));
  const confirm = await screen.findByRole('dialog');
  expect(confirm).toHaveTextContent(/anche le foto/i);
  await userEvent.click(within(confirm).getByRole('button', { name: 'Elimina' }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'DELETE /maintenance/m1')).toBe(true),
  );
});
