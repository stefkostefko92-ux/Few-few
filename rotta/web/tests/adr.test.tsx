import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { TripDetailPage } from '@/pages/TripDetail';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';
import { stop } from './trip-fixture';

/** ADR in the trip detail (SPEC inv. 101) and the pallets returned on site (inv. 100). */
afterEach(() => vi.unstubAllGlobals());

const adr = (o: Record<string, unknown> = {}) => ({
  warnings: ['ADR_DRIVER_CERT', 'ADR_CHECKS'],
  check: { document: true, instructions: false, equipment: false, at: null },
  ...o,
});

const trip = (o: Record<string, unknown> = {}, stops: unknown[] = []) => ({
  trip: {
    id: 't1',
    date: '2026-12-08T00:00:00.000Z',
    reference: null,
    status: 'IN_PROGRESS',
    driverId: 'd1',
    vehicleId: null,
    trailerId: null,
    notes: null,
    version: 2,
    driver: { id: 'd1', firstName: 'Marco', lastName: 'Verdi' },
    vehicle: null,
    trailer: null,
    stops,
    ...o,
  },
});

const page = (me: Me = ME as Me) => (
  <I18nProvider locale="it">
    <SessionProvider me={me}>
      <MemoryRouter initialEntries={['/viaggi/t1']}>
        <Routes>
          <Route path="/viaggi/:id" element={<TripDetailPage />} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>
  </I18nProvider>
);

const done = stop('s1', 1, {
  status: 'DONE',
  completedAt: '2026-12-08T09:00:00.000Z',
  palletType: 'EPAL',
  palletCount: 12,
  palletTerms: 'EXCHANGE',
  palletsReturned: null,
});

test('ADR: warnings are shown, never blocking; the dispatcher confirms the three carrier checks', async () => {
  const server = mockServer({
    'GET /trips/t1': [
      () => ({ status: 200, json: trip({ adr: adr() }) }),
      () => ({
        status: 200,
        json: trip({
          adr: adr({
            warnings: ['ADR_DRIVER_CERT'],
            check: {
              document: true,
              instructions: true,
              equipment: true,
              at: '2026-12-08T07:30:00.000Z',
            },
          }),
        }),
      }),
    ],
    'PUT /trips/t1/adr-check': (b) => ({
      status: 200,
      json: { adr: adr({ check: { ...(b as object), at: '2026-12-08T07:30:00.000Z' } }) },
    }),
  });
  const user = userEvent.setup();
  renderWithQuery(page());
  const panel = (await screen.findByRole('heading', { name: /Merci pericolose/ })).closest(
    'section, div',
  )!.parentElement!;
  expect(panel).toHaveTextContent('certificato di formazione ADR (8.2)');
  expect(panel).toHaveTextContent('1.1.3.6');
  expect(panel).toHaveTextContent(
    'Promemoria indicativo di alcune verifiche del vettore (ADR 1.4.2.2.1 e 5.4.3): non le sostituisce. Classificazione, imballaggio e documento di trasporto spettano al mittente (1.4.2.1). Rotta non verifica esenzioni, quantità, pannelli arancioni, sovraccarico né cisterne.',
  );
  await user.click(within(panel).getByRole('checkbox', { name: /Istruzioni scritte/ }));
  await user.click(within(panel).getByRole('checkbox', { name: /Equipaggiamento/ }));
  await user.click(within(panel).getByRole('button', { name: 'Salva' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'PUT /trips/t1/adr-check')?.body).toEqual({
      document: true,
      instructions: true,
      equipment: true,
    }),
  );
  expect(await within(panel).findByText(/Ultima conferma:/)).toBeInTheDocument();
});

test('ADR: a viewer sees the checks but cannot change them; a trip without dangerous goods has no panel', async () => {
  mockServer({ 'GET /trips/t1': () => ({ status: 200, json: trip({ adr: adr() }) }) });
  const { unmount } = renderWithQuery(page({ ...ME, role: 'VIEWER' } as Me));
  const box = await screen.findByRole('checkbox', { name: /Documento di trasporto/ });
  expect(box).toBeChecked();
  expect(box).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Salva' })).toBeNull();
  unmount();
  vi.unstubAllGlobals();
  mockServer({ 'GET /trips/t1': () => ({ status: 200, json: trip({ adr: null }) }) });
  renderWithQuery(page());
  expect(await screen.findByText('Marco Verdi')).toBeInTheDocument();
  expect(screen.queryByText('Merci pericolose (ADR)')).toBeNull();
});

test('pallets on a done stop: the line and the terms; returns are saved, more than loaded is refused here', async () => {
  const server = mockServer({
    'GET /trips/t1': () => ({ status: 200, json: trip({}, [done]) }),
    'PUT /stops/s1/pallets': (b) => ({
      status: 200,
      json: { stop: { ...done, ...(b as object) } },
    }),
  });
  const user = userEvent.setup();
  renderWithQuery(page());
  expect(await screen.findByText('12 EPAL')).toBeInTheDocument();
  expect(screen.getByText('Interscambio')).toBeInTheDocument();
  const field = screen.getByLabelText(/Pallet resi sul posto/);
  const save = screen.getByRole('button', { name: 'Salva' });
  await user.type(field, '13');
  expect(field).toHaveAttribute('aria-invalid', 'true');
  expect(save).toBeDisabled();
  await user.clear(field);
  await user.type(field, '9');
  await user.click(save);
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'PUT /stops/s1/pallets')?.body).toEqual({
      palletsReturned: 9,
    }),
  );
});

test('pallets on a pending stop or sold pallets: no returns field', async () => {
  mockServer({
    'GET /trips/t1': () => ({
      status: 200,
      json: trip({}, [
        { ...done, status: 'PENDING', completedAt: null },
        stop('s2', 2, {
          status: 'DONE',
          palletType: 'OTHER',
          palletTypeName: 'CHEP',
          palletCount: 4,
          palletTerms: 'SOLD',
        }),
      ]),
    }),
  });
  renderWithQuery(page());
  expect(await screen.findByText('12 EPAL')).toBeInTheDocument();
  expect(screen.getByText('4 CHEP')).toBeInTheDocument();
  expect(screen.getByText('Venduti')).toBeInTheDocument();
  expect(screen.queryByLabelText(/Pallet resi sul posto/)).toBeNull();
});
