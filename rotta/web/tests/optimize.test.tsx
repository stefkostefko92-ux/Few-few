import { afterEach, expect, test, vi } from 'vitest';
import { useState } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OptimizePanel } from '@/editor/OptimizePanel';
import { emptyStop, reorderStops, type StopDraft } from '@/editor/model';
import { mockServer } from './helpers';
import { wrap } from './fuel-fixture';

/** “Optimise the order” in the trip editor: a proposal only, applied to the draft, saved by a person (SPEC inv. 99). */
afterEach(() => vi.unstubAllGlobals());

const stop = (id: string | undefined, name: string, locked = false): StopDraft => ({
  ...emptyStop(),
  ...(id ? { id } : {}),
  name,
  locked,
});

const plan = (over: Record<string, unknown> = {}) => ({
  status: 200,
  json: {
    plan: {
      changed: true,
      order: ['a', 'c', 'b'],
      before: { distanceM: 212_400, durationS: 4 * 3600 + 30 * 60, lateStops: 1, lateS: 1200 },
      after: { distanceM: 180_000, durationS: 3 * 3600 + 50 * 60, lateStops: 0, lateS: 0 },
      precedenceFixed: false,
      windows: true,
      start: 'DEPOT',
      end: 'DEPOT',
      ...over,
    },
  },
});

function Editor({ initial }: { initial: StopDraft[] }) {
  const [stops, setStops] = useState(initial);
  return (
    <>
      <button type="button" onClick={() => setStops((all) => [...all].reverse())}>
        reverse
      </button>
      <ol aria-label="stops">
        {stops.map((s) => (
          <li key={s.key}>{s.name}</li>
        ))}
      </ol>
      <OptimizePanel
        tripId="t1"
        stops={stops}
        onApply={(order) => setStops((all) => reorderStops(all, order))}
      />
    </>
  );
}

const names = () => screen.getAllByRole('listitem').map((li) => li.textContent);

const three = () => [stop('a', 'Sassuolo'), stop('b', 'Milano'), stop('c', 'Verona')];

test('model: the draft follows the given order and keeps any stop the order does not name', () => {
  const all = [...three(), stop(undefined, 'Nuova')];
  expect(reorderStops(all, ['c', 'a', 'b']).map((s) => s.name)).toEqual([
    'Verona',
    'Sassuolo',
    'Milano',
    'Nuova',
  ]);
  expect(reorderStops(all, ['c', 'a', 'b'])[0]).toBe(all[2]);
});

test('optimise: the editor order is sent, before and after are shown, “Apply the order” reorders the draft', async () => {
  const server = mockServer({ 'POST /trips/t1/optimize': () => plan() });
  const user = userEvent.setup();
  wrap(<Editor initial={three()} />);
  await user.click(screen.getByRole('button', { name: 'Ottimizza l’ordine' }));
  expect(await screen.findByText('212,4 km')).toBeInTheDocument();
  expect(screen.getByText('180 km')).toBeInTheDocument();
  expect(screen.getByText('4 h 30 min')).toBeInTheDocument();
  expect(screen.getByText('3 h 50 min')).toBeInTheDocument();
  expect(screen.getByText('1 (20 min)')).toBeInTheDocument();
  expect(screen.getByText('Partenza dalla sede, rientro in sede.')).toBeInTheDocument();
  expect(server.calls[0]?.body).toEqual({ order: ['a', 'b', 'c'] });
  await user.click(screen.getByRole('button', { name: 'Applica l’ordine' }));
  expect(names()).toEqual(['Sassuolo', 'Verona', 'Milano']);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Ordine applicato: salva il viaggio per confermarlo.',
  );
  expect(screen.queryByRole('button', { name: 'Applica l’ordine' })).toBeNull();
});

test('optimise: a result for another order is hidden once the draft changes', async () => {
  mockServer({ 'POST /trips/t1/optimize': () => plan() });
  const user = userEvent.setup();
  wrap(<Editor initial={three()} />);
  await user.click(screen.getByRole('button', { name: 'Ottimizza l’ordine' }));
  expect(await screen.findByRole('button', { name: 'Applica l’ordine' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'reverse' }));
  expect(screen.queryByRole('button', { name: 'Applica l’ordine' })).toBeNull();
  expect(screen.queryByText('212,4 km')).toBeNull();
});

test('optimise: the current order already best, no windows and a fixed delivery are said in words', async () => {
  mockServer({
    'POST /trips/t1/optimize': () =>
      plan({ changed: false, order: ['a', 'b', 'c'], windows: false, precedenceFixed: false }),
  });
  const user = userEvent.setup();
  wrap(<Editor initial={three()} />);
  await user.click(screen.getByRole('button', { name: 'Ottimizza l’ordine' }));
  expect(await screen.findByText('L’ordine attuale è già il migliore.')).toBeInTheDocument();
  expect(
    screen.getByText('Senza ora di partenza del viaggio le finestre orarie non contano.'),
  ).toBeInTheDocument();
  expect(screen.queryByText('Fermate in ritardo')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Applica l’ordine' })).toBeNull();
});

test('optimise: a delivery before its pickup today is called out', async () => {
  mockServer({ 'POST /trips/t1/optimize': () => plan({ precedenceFixed: true }) });
  const user = userEvent.setup();
  wrap(<Editor initial={three()} />);
  await user.click(screen.getByRole('button', { name: 'Ottimizza l’ordine' }));
  expect(
    await screen.findByText(
      'Nell’ordine attuale una consegna viene prima del suo carico: la proposta lo corregge.',
    ),
  ).toBeInTheDocument();
});

test('optimise: a new unsaved stop turns the button off and says why; nothing is sent', () => {
  const server = mockServer({});
  wrap(<Editor initial={[...three(), stop(undefined, 'Nuova')]} />);
  expect(screen.getByRole('button', { name: 'Ottimizza l’ordine' })).toBeDisabled();
  expect(screen.getByText('Salva prima il viaggio: c’è una fermata nuova.')).toBeInTheDocument();
  expect(server.calls).toHaveLength(0);
});

test('optimise: under two stops still to do the button is off', () => {
  mockServer({});
  wrap(<Editor initial={[stop('a', 'Sassuolo', true), stop('b', 'Milano')]} />);
  expect(screen.getByRole('button', { name: 'Ottimizza l’ordine' })).toBeDisabled();
  expect(screen.getByText('Servono almeno due fermate ancora da fare.')).toBeInTheDocument();
});

test('optimise: the server’s refusals are explained in words', async () => {
  mockServer({
    'POST /trips/t1/optimize': [
      () => ({ status: 409, json: { error: 'NO_COORDS', count: 2 } }),
      () => ({ status: 409, json: { error: 'STOPS_CHANGED' } }),
    ],
  });
  const user = userEvent.setup();
  wrap(<Editor initial={three()} />);
  const run = screen.getByRole('button', { name: 'Ottimizza l’ordine' });
  await user.click(run);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Alcune fermate non hanno ancora la posizione sulla mappa',
  );
  await user.click(run);
  expect(await screen.findByText(/Le fermate sono cambiate/)).toBeInTheDocument();
});
