import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AccessPurpose } from '@/api/session-schemas';
import { I18nProvider } from '@/i18n/I18n';
import { TripTrack } from '@/map/TripTrack';
import { mockServer, renderWithQuery } from './helpers';

/**
 * The GPS track of a trip (SPEC inv. 80, 83): read only after a reason is chosen and the button is pressed —
 * every read is audited with the reason. The rebuilt road is an estimate and says so.
 */
vi.mock('@/map/TrackMap', () => ({
  default: ({ points, segments }: { points: unknown[]; segments: unknown[] }) => (
    <div data-testid="track">{`${points.length} points, ${segments.length} segments`}</div>
  ),
}));
afterEach(() => vi.unstubAllGlobals());

const P = (min: number, lat: number, lng: number) => ({
  recordedAt: `2026-12-02T0${min}:00:00Z`,
  lat,
  lng,
  accuracyM: 10,
});
const POSITIONS = [P(7, 44.0, 11.0), P(8, 44.0, 11.1), P(9, 44.1, 11.1)];
const SEGMENTS = [
  {
    kind: 'road',
    coords: [
      [11.0, 44.0],
      [11.05, 44.001],
      [11.1, 44.0],
    ],
  },
  {
    kind: 'straight',
    coords: [
      [11.1, 44.0],
      [11.1, 44.1],
    ],
  },
];
const answer = (over: Record<string, unknown> = {}) => ({
  status: 200,
  json: {
    positions: POSITIONS,
    segments: SEGMENTS,
    km: 19.4,
    reconstruction: 'ok',
    disciplinary: false,
    ...over,
  },
});

const open = (purposes: AccessPurpose[] = ['OPERATIONS', 'CUSTOMER_CLAIM']) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <TripTrack tripId="t1" stops={[]} purposes={purposes} />
    </I18nProvider>,
  );

const show = () => userEvent.click(screen.getByRole('button', { name: 'Mostra il percorso GPS' }));

test('83: nothing is read until a reason is chosen; the reason goes with the read', async () => {
  const { calls } = mockServer({ 'GET /trips/t1/positions': () => answer() });
  open();
  const button = screen.getByRole('button', { name: 'Mostra il percorso GPS' });
  expect(button).toBeDisabled();
  const reason = screen.getByLabelText('Motivo della consultazione');
  expect(
    Array.from((reason as HTMLSelectElement).options).map((o) => o.value),
    'only the reasons the owner allowed',
  ).toEqual(['', 'OPERATIONS', 'CUSTOMER_CLAIM']);
  expect(calls).toHaveLength(0);

  await userEvent.selectOptions(reason, 'CUSTOMER_CLAIM');
  await show();
  expect(await screen.findByText(/3 posizioni dalle/)).toBeInTheDocument();
  expect(await screen.findByTestId('track')).toHaveTextContent('3 points, 2 segments');
  const reads = calls.filter((c) => c.key === 'GET /trips/t1/positions');
  expect(reads).toHaveLength(1);
  expect(reads[0]!.search).toBe('?purpose=CUSTOMER_CLAIM');
});

test('83: a new reason is a new request — nothing is read until the button is pressed again', async () => {
  const { calls } = mockServer({ 'GET /trips/t1/positions': () => answer() });
  open();
  const reason = screen.getByLabelText('Motivo della consultazione');
  await userEvent.selectOptions(reason, 'OPERATIONS');
  await show();
  expect(await screen.findByTestId('track')).toBeInTheDocument();
  await userEvent.selectOptions(reason, 'CUSTOMER_CLAIM');
  expect(screen.queryByTestId('track'), 'the map read for the old reason is gone').toBeNull();
  const reads = () => calls.filter((c) => c.key === 'GET /trips/t1/positions');
  expect(reads()).toHaveLength(1);
  await show();
  expect(await screen.findByTestId('track')).toBeInTheDocument();
  expect(reads().map((c) => c.search)).toEqual(['?purpose=OPERATIONS', '?purpose=CUSTOMER_CLAIM']);
});

test('83: the rebuilt road is an estimate — label, km, legend and the disciplinary note', async () => {
  mockServer({ 'GET /trips/t1/positions': () => answer() });
  open();
  await userEvent.selectOptions(screen.getByLabelText('Motivo della consultazione'), 'OPERATIONS');
  await show();
  expect(
    await screen.findByText('Percorso ricostruito su strada — stima, non misurato.'),
  ).toBeInTheDocument();
  expect(screen.getByText(/Circa 19,4 km su strada \(stima\)/)).toBeInTheDocument();
  expect(screen.getByText(/non usarli per stipendi o fatture/)).toBeInTheDocument();
  expect(screen.getByText('Strada ricostruita (stima)')).toBeInTheDocument();
  expect(screen.getByText('Linea retta tra due posizioni')).toBeInTheDocument();
  expect(screen.getByText('Posizione registrata')).toBeInTheDocument();
  expect(
    screen.getByText('Non utilizzabile a fini disciplinari (art. 4, c. 3 L. 300/1970).'),
  ).toBeInTheDocument();
});

test('83: straight lines only — no road in the legend; disciplinary use as the server says for this trip', async () => {
  mockServer({
    'GET /trips/t1/positions': [
      () =>
        answer({
          segments: [SEGMENTS[1]],
          km: 11.1,
          reconstruction: 'unavailable',
          disciplinary: true,
        }),
      () => answer({ segments: [SEGMENTS[1]], km: 11.1, reconstruction: 'off' }),
    ],
  });
  const a = open(['OPERATIONS']);
  await userEvent.selectOptions(screen.getByLabelText('Motivo della consultazione'), 'OPERATIONS');
  await show();
  expect(
    await screen.findByText(/La ricostruzione su strada non è disponibile ora/),
  ).toBeInTheDocument();
  expect(screen.getByText(/Circa 11,1 km in linea retta/)).toBeInTheDocument();
  expect(screen.queryByText('Strada ricostruita (stima)')).not.toBeInTheDocument();
  expect(
    screen.getByText(
      "Uso disciplinare previsto dall'informativa per le posizioni di questo viaggio: contano solo i punti rilevati, non la ricostruzione.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Non utilizzabile a fini disciplinari/)).not.toBeInTheDocument();
  a.unmount();

  open(['OPERATIONS']);
  await userEvent.selectOptions(screen.getByLabelText('Motivo della consultazione'), 'OPERATIONS');
  await show();
  expect(await screen.findByText(/Circa 11,1 km in linea retta/)).toBeInTheDocument();
  expect(screen.queryByText(/Percorso ricostruito/)).not.toBeInTheDocument();
  expect(screen.queryByText(/non è disponibile ora/)).not.toBeInTheDocument();
});

test('83: the legend lists only the kinds of line on the map', async () => {
  mockServer({ 'GET /trips/t1/positions': () => answer({ segments: [SEGMENTS[0]], km: 8.2 }) });
  open();
  await userEvent.selectOptions(screen.getByLabelText('Motivo della consultazione'), 'OPERATIONS');
  await show();
  expect(await screen.findByText('Strada ricostruita (stima)')).toBeInTheDocument();
  expect(screen.queryByText('Linea retta tra due posizioni')).not.toBeInTheDocument();
  expect(screen.getByText('Posizione registrata')).toBeInTheDocument();
});

test('83: without allowed reasons nothing can be read, and the page says why', () => {
  const { calls } = mockServer({});
  open([]);
  expect(screen.getByText(/non ha ancora scelto i motivi di consultazione/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Mostra il percorso GPS' })).toBeNull();
  expect(calls).toHaveLength(0);
});

test('no samples explains why; each refusal says what is missing', async () => {
  mockServer({
    'GET /trips/t1/positions': [
      () => answer({ positions: [], segments: [], km: 0 }),
      () => ({ status: 403, json: { error: 'FORBIDDEN' } }),
      () => ({ status: 403, json: { error: 'PURPOSE_NOT_ALLOWED' } }),
      () => ({ status: 403, json: { error: 'ROUTE_VIEW_OFF' } }),
    ],
  });
  const expectations = [
    /Nessuna posizione/,
    /lo vedono solo i ruoli scelti/,
    /non è più tra quelli ammessi/,
    /non ha attivato la visualizzazione del percorso/,
  ];
  for (const text of expectations) {
    const view = open();
    await userEvent.selectOptions(
      screen.getByLabelText('Motivo della consultazione'),
      'OPERATIONS',
    );
    await show();
    expect(await screen.findByText(text)).toBeInTheDocument();
    view.unmount();
  }
});
