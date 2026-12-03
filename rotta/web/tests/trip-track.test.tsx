import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '@/i18n/I18n';
import { TripTrack } from '@/map/TripTrack';
import { mockServer, renderWithQuery } from './helpers';

/** The GPS track of a trip: read only on request, because every read is audited (SPEC inv. 80). */
vi.mock('@/map/TrackMap', () => ({
  default: ({ points }: { points: unknown[] }) => <div data-testid="track">{points.length}</div>,
}));
afterEach(() => vi.unstubAllGlobals());

const P = (min: number, lat: number, lng: number) => ({
  recordedAt: `2026-12-02T0${min}:00:00Z`,
  lat,
  lng,
  accuracyM: 10,
});

const open = () =>
  renderWithQuery(
    <I18nProvider locale="it">
      <TripTrack tripId="t1" stops={[]} />
    </I18nProvider>,
  );

test('nothing is read until the button is pressed; then the summary and the map show', async () => {
  const { calls } = mockServer({
    'GET /trips/t1/positions': () => ({
      status: 200,
      json: { positions: [P(7, 44.0, 11.0), P(8, 44.0, 11.1), P(9, 44.1, 11.1)] },
    }),
  });
  open();
  expect(calls).toHaveLength(0);
  await userEvent.click(screen.getByRole('button', { name: 'Mostra il percorso GPS' }));
  expect(await screen.findByText(/3 posizioni/)).toBeInTheDocument();
  expect(screen.getByText(/circa 19 km/)).toBeInTheDocument();
  expect(await screen.findByTestId('track')).toHaveTextContent('3');
  expect(calls.filter((c) => c.key === 'GET /trips/t1/positions')).toHaveLength(1);
});

test('no samples explains why; a refused read says who may see it', async () => {
  mockServer({
    'GET /trips/t1/positions': [
      () => ({ status: 200, json: { positions: [] } }),
      () => ({ status: 403, json: { error: 'FORBIDDEN' } }),
    ],
  });
  const a = open();
  await userEvent.click(screen.getByRole('button', { name: 'Mostra il percorso GPS' }));
  expect(await screen.findByText(/Nessuna posizione/)).toBeInTheDocument();
  a.unmount();

  open();
  await userEvent.click(screen.getByRole('button', { name: 'Mostra il percorso GPS' }));
  expect(await screen.findByText(/lo vedono solo i ruoli scelti/)).toBeInTheDocument();
});
