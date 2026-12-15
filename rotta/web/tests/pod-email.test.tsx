import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { TripDetailPage } from '@/pages/TripDetail';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** POD по имейл до клиента от страницата на курса (SPEC инв. 56). */

afterEach(() => vi.unstubAllGlobals());

const stop = (podEmailedAt: string | null) => ({
  id: 's1',
  seq: 1,
  kind: 'DELIVERY',
  customerId: 'c1',
  name: 'Magazzini Reno',
  address: 'Via I. Barozzi 8',
  city: 'Monteveglio',
  postalCode: null,
  province: 'BO',
  country: 'IT',
  windowFrom: null,
  windowTo: null,
  requiredAt: null,
  notes: null,
  goodsDescription: null,
  packageCount: null,
  expectedCents: null,
  collectedCents: null,
  status: 'DONE',
  outcomeCode: 'DONE',
  outcomeNote: null,
  completedAt: '2026-12-02T07:52:00.000Z',
  podEmailedAt,
  delayReason: null,
  delayNote: null,
  delayAt: null,
  delayEtaAt: null,
  parcels: [],
  attachments: [],
});

const trip = (podEmailedAt: string | null) => ({
  trip: {
    id: 't1',
    date: '2026-12-02T00:00:00.000Z',
    reference: null,
    status: 'IN_PROGRESS',
    driverId: null,
    vehicleId: null,
    trailerId: null,
    notes: null,
    version: 3,
    driver: null,
    vehicle: null,
    trailer: null,
    stops: [stop(podEmailedAt)],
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

test('the dispatcher sends the POD to the customer; the page says it is on its way', async () => {
  const { calls } = mockServer({
    'GET /trips/t1': () => ({ status: 200, json: trip(null) }),
    'POST /stops/s1/pod-email': () => ({ status: 202, json: { ok: true } }),
  });
  renderWithQuery(page());
  await userEvent.click(await screen.findByRole('button', { name: 'Invia al cliente' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Invio in programma');
  expect(calls.some((c) => c.key === 'POST /stops/s1/pod-email')).toBe(true);
});

test('already sent: the time is shown and the button sends again; a customer without email is explained', async () => {
  mockServer({
    'GET /trips/t1': () => ({ status: 200, json: trip('2026-12-02T08:05:00.000Z') }),
    'POST /stops/s1/pod-email': () => ({ status: 409, json: { error: 'NO_EMAIL' } }),
  });
  renderWithQuery(page());
  expect(await screen.findByText('Inviata al cliente alle 09:05')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Invia di nuovo' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Il cliente non ha un indirizzo email.',
  );
});

test('a viewer sees when the POD left, without the button', async () => {
  mockServer({ 'GET /trips/t1': () => ({ status: 200, json: trip('2026-12-02T08:05:00.000Z') }) });
  renderWithQuery(page({ ...ME, role: 'VIEWER' } as Me));
  expect(await screen.findByText('Inviata al cliente alle 09:05')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Invia/ })).toBeNull();
});
