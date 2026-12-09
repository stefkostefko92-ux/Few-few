import { afterEach, expect, test, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { MapPage } from '@/pages/MapPage';
import type { Me } from '@/api/schemas';
import { timeOf, todayIso } from '@/lib/format';
import { ME, mockServer, renderWithQuery } from './helpers';

/** The day map with the drivers' live positions and the stops without coordinates (SPEC inv. 80). */
vi.mock('@/map/StopsMap', () => ({
  default: ({ trips, drivers }: { trips: unknown[]; drivers: unknown[] }) => (
    <div data-testid="map">{`${trips.length} trips, ${drivers.length} drivers`}</div>
  ),
}));
afterEach(() => vi.unstubAllGlobals());

const recordedAt = new Date().toISOString();
const MAP = {
  trips: [
    {
      id: 't1',
      reference: 'BO-1',
      stops: [
        {
          id: 's1',
          seq: 1,
          kind: 'PICKUP',
          name: 'Magazzino',
          city: 'Bologna',
          status: 'DONE',
          lat: 44.5,
          lng: 11.3,
        },
        {
          id: 's2',
          seq: 2,
          kind: 'DELIVERY',
          name: 'Bar Roma',
          city: 'Imola',
          status: 'PENDING',
          lat: null,
          lng: null,
        },
      ],
    },
  ],
};
const LIVE = {
  samplingSeconds: 600,
  live: [
    {
      sessionId: 'ses1',
      tripId: 't1',
      reference: 'BO-1',
      plate: 'FX123AB',
      driver: { id: 'd1', firstName: 'Mario', lastName: 'Rossi' },
      onBreak: false,
      startedAt: recordedAt,
      position: { recordedAt, lat: 44.51, lng: 11.31, accuracyM: 10 },
    },
  ],
};

type Tracking = NonNullable<Me['tracking']>;
const OFF: Tracking = {
  active: false,
  live: false,
  route: false,
  reconstruction: false,
  purposes: [],
  disciplinaryUse: false,
};
const ON: Tracking = { ...OFF, active: true, live: true, purposes: ['OPERATIONS', 'SAFETY'] };

const open = (over: Partial<Tracking>, role = 'DISPATCHER') =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={{ ...ME, role, tracking: { ...ON, ...over } } as Me}>
        <MemoryRouter>
          <MapPage />
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

/** The reason is chosen before the first read and lives only in the page (SPEC inv. 83). */
const choose = async (purpose: string) =>
  userEvent.selectOptions(await screen.findByLabelText('Motivo della consultazione'), purpose);

test('today, a role that may see positions gets the drivers on the map and in the list', async () => {
  const { calls } = mockServer({
    'GET /map': () => ({ status: 200, json: MAP }),
    'GET /live': () => ({ status: 200, json: LIVE }),
  });
  open({});
  await choose('SAFETY');
  expect(await screen.findByText('Mario Rossi')).toBeInTheDocument();
  expect(screen.getByText('BO-1 · FX123AB')).toBeInTheDocument();
  expect(screen.getByText(`Posizione alle ${timeOf(recordedAt, 'it-IT')}`)).toBeInTheDocument();
  expect(await screen.findByText('1 trips, 1 drivers')).toBeInTheDocument();
  expect(
    screen.getByText(/Ogni consultazione delle posizioni resta nel registro/),
  ).toBeInTheDocument();
  const reads = calls.filter((c) => c.key === 'GET /live');
  expect(reads).toHaveLength(1);
  expect(reads[0]!.search).toBe('?purpose=SAFETY');
});

test('83: no live read before a reason is chosen; without allowed reasons the page says why', async () => {
  const first = mockServer({
    'GET /map': () => ({ status: 200, json: MAP }),
    'GET /live': () => ({ status: 200, json: LIVE }),
  });
  const a = open({});
  const reason = await screen.findByLabelText('Motivo della consultazione');
  expect(
    Array.from((reason as HTMLSelectElement).options).map((o) => o.value),
    'only the reasons the owner allowed',
  ).toEqual(['', 'OPERATIONS', 'SAFETY']);
  expect(await screen.findByText('1 trips, 0 drivers')).toBeInTheDocument();
  expect(first.calls.some((c) => c.key === 'GET /live')).toBe(false);
  a.unmount();

  const second = mockServer({ 'GET /map': () => ({ status: 200, json: MAP }) });
  open({ purposes: [] });
  expect(
    await screen.findByText(/non ha ancora scelto i motivi di consultazione/),
  ).toBeInTheDocument();
  expect(screen.queryByLabelText('Motivo della consultazione')).toBeNull();
  expect(second.calls.some((c) => c.key === 'GET /live')).toBe(false);
});

test('without the role, with GPS off or on another day the positions are not read', async () => {
  const first = mockServer({ 'GET /map': () => ({ status: 200, json: MAP }) });
  const a = open({ live: false });
  expect(await screen.findByText(/la vedono solo i ruoli scelti/)).toBeInTheDocument();
  expect(screen.queryByLabelText('Motivo della consultazione')).toBeNull();
  expect(first.calls.some((c) => c.key === 'GET /live')).toBe(false);
  a.unmount();

  const second = mockServer({ 'GET /map': () => ({ status: 200, json: MAP }) });
  const b = open({ active: false });
  expect(await screen.findByText(/Il GPS non è attivo/)).toBeInTheDocument();
  expect(second.calls.some((c) => c.key === 'GET /live')).toBe(false);
  b.unmount();

  mockServer({
    'GET /map': () => ({ status: 200, json: MAP }),
    'GET /live': () => ({ status: 200, json: LIVE }),
  });
  open({});
  await choose('OPERATIONS');
  fireEvent.change(screen.getByLabelText('Giorno'), { target: { value: '2026-01-05' } });
  expect(await screen.findByText(/solo sulla mappa di oggi/)).toBeInTheDocument();
  expect(screen.queryByText('Mario Rossi')).not.toBeInTheDocument();
});

test('the stops without coordinates are listed and a dispatcher can search them again', async () => {
  const { calls } = mockServer({
    'GET /map': () => ({ status: 200, json: MAP }),
    'GET /live': () => ({ status: 200, json: LIVE }),
    'POST /map/geocode': [
      () => ({ status: 200, json: { queued: 1 } }),
      () => ({ status: 409, json: { error: 'GEOCODER_OFF' } }),
    ],
  });
  open({});
  await userEvent.click(await screen.findByText(/senza coordinate: 1/));
  expect(screen.getByText('Bar Roma')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Viaggio BO-1' })).toHaveAttribute('href', '/viaggi/t1');

  await userEvent.click(screen.getByRole('button', { name: 'Cerca di nuovo gli indirizzi' }));
  expect(await screen.findByText(/1 indirizzo in ricerca/)).toBeInTheDocument();
  expect(calls.find((c) => c.key === 'POST /map/geocode')?.body).toEqual({ date: todayIso() });

  await userEvent.click(screen.getByRole('button', { name: 'Cerca di nuovo gli indirizzi' }));
  expect(await screen.findByText(/serve la chiave OpenCage/)).toBeInTheDocument();
});

test('a viewer sees the list of stops without coordinates but not the search button', async () => {
  mockServer({ 'GET /map': () => ({ status: 200, json: MAP }) });
  open({ live: false }, 'VIEWER');
  await userEvent.click(await screen.findByText(/senza coordinate: 1/));
  expect(screen.getByText('Bar Roma')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Cerca di nuovo gli indirizzi' })).toBeNull();
});
