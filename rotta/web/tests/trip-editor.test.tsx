import { afterEach, expect, test, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { TripEditor } from '@/pages/TripEditor';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';
import { stop, tripWith } from './trip-fixture';

/** Редакторът на курса (M24): дата, държава на спирката, грешка при зареждане, редът на спирките (инв. 99). */
afterEach(() => vi.unstubAllGlobals());

const at = (path: string) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={{ ...ME, role: 'DISPATCHER' } as Me}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/viaggi/nuovo" element={<TripEditor />} />
            <Route path="/viaggi/:id/modifica" element={<TripEditor />} />
            <Route path="/viaggi/:id" element={<p>saved</p>} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

async function fillStops() {
  const names = await screen.findAllByLabelText('Nome sulla fermata');
  const addresses = screen.getAllByLabelText('Indirizzo');
  for (const [i, n] of names.entries()) {
    await userEvent.type(n, `Ditta ${i + 1}`);
    await userEvent.type(addresses[i]!, `Via Roma ${i + 1}`);
  }
}

test('an empty date is marked on the field and nothing is sent', async () => {
  const server = mockServer({});
  at('/viaggi/nuovo?d=2026-12-08');
  await fillStops();
  fireEvent.change(screen.getByLabelText('Data'), { target: { value: '' } });
  await userEvent.click(screen.getByRole('button', { name: /Salva viaggio/ }));
  expect(await screen.findByText('Indica la data del viaggio.')).toBeInTheDocument();
  expect(screen.getByLabelText('Data')).toHaveAttribute('aria-invalid', 'true');
  expect(server.calls.some((c) => c.key === 'POST /trips')).toBe(false);
});

test('a stop abroad keeps its country for the consignment note', async () => {
  const server = mockServer({
    'POST /trips': () => ({ status: 201, json: { trip: { id: 't1' } } }),
  });
  at('/viaggi/nuovo?d=2026-12-08');
  await fillStops();
  const country = screen.getAllByLabelText('Paese')[1]!;
  await userEvent.clear(country);
  await userEvent.type(country, 'fr');
  await userEvent.click(screen.getByRole('button', { name: /Salva viaggio/ }));
  await vi.waitFor(() => expect(server.calls.some((c) => c.key === 'POST /trips')).toBe(true));
  const body = server.calls.find((c) => c.key === 'POST /trips')?.body as {
    stops: { country: string }[];
  };
  expect(body.stops.map((s) => s.country)).toEqual(['IT', 'FR']);
});

test('a trip that does not load says why instead of “Loading…” forever', async () => {
  mockServer({ 'GET /trips/t9': () => ({ status: 500, json: { error: 'INTERNAL' } }) });
  at('/viaggi/t9/modifica');
  expect(await screen.findByRole('alert')).toHaveTextContent('Qualcosa non ha funzionato');
});

test('a new trip has no “Optimise the order”: there is nothing saved to order yet', async () => {
  mockServer({});
  at('/viaggi/nuovo?d=2026-12-08');
  await screen.findAllByLabelText('Nome sulla fermata');
  expect(screen.queryByRole('button', { name: 'Ottimizza l’ordine' })).toBeNull();
});

test('a saved trip: the proposed order is applied to the draft and saved with the usual PUT', async () => {
  const trip = tripWith([stop('s1', 1, { kind: 'PICKUP' }), stop('s2', 2), stop('s3', 3)]);
  const server = mockServer({
    'GET /trips/t1': () => ({ status: 200, json: trip }),
    'POST /trips/t1/optimize': () => ({
      status: 200,
      json: {
        plan: {
          changed: true,
          order: ['s1', 's3', 's2'],
          before: { distanceM: 90_000, durationS: 7200, lateStops: 0, lateS: 0 },
          after: { distanceM: 70_000, durationS: 6000, lateStops: 0, lateS: 0 },
          precedenceFixed: false,
          windows: false,
          start: 'FREE',
          end: 'FREE',
        },
      },
    }),
    'PUT /trips/t1': () => ({ status: 200, json: { trip: { id: 't1' } } }),
  });
  at('/viaggi/t1/modifica');
  await userEvent.click(await screen.findByRole('button', { name: 'Ottimizza l’ordine' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Applica l’ordine' }));
  expect(server.calls.some((c) => c.key === 'PUT /trips/t1')).toBe(false);
  await userEvent.click(screen.getByRole('button', { name: /Salva viaggio/ }));
  await vi.waitFor(() => expect(server.calls.some((c) => c.key === 'PUT /trips/t1')).toBe(true));
  const body = server.calls.find((c) => c.key === 'PUT /trips/t1')?.body as {
    stops: { id?: string; seq: number }[];
  };
  expect(body.stops.map((s) => [s.id, s.seq])).toEqual([
    ['s1', 1],
    ['s3', 2],
    ['s2', 3],
  ]);
});
