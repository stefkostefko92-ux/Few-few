import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Km } from '@/pages/Km';
import { totals, type KmRow } from '@/api/reports';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Отчетът за км (SPEC инв. 60). */

afterEach(() => vi.unstubAllGlobals());

const row = (over: Partial<KmRow>): KmRow => ({
  id: 't1',
  date: '2026-12-01',
  reference: null,
  status: 'COMPLETED',
  plate: 'FX 391 EY',
  driver: { id: 'd1', firstName: 'Mario', lastName: 'Rossi' },
  stops: { done: 7, failed: 0, total: 7 },
  odometerStartKm: 119_588,
  odometerEndKm: 119_998,
  drivenKm: 410,
  routeKm: 398.2,
  checklistIssues: 0,
  ...over,
});

test('totals add up by driver and by vehicle; a trip without readings adds no dashboard km', () => {
  const rows = [
    row({}),
    row({ id: 't2', drivenKm: null, odometerEndKm: null, routeKm: 214.6 }),
    row({
      id: 't3',
      plate: 'GA 112 KZ',
      driver: { id: 'd2', firstName: 'Luca', lastName: 'Verdi' },
      drivenKm: 95,
      routeKm: 90,
    }),
  ];
  expect(totals(rows, 'driver')).toEqual([
    { key: 'd1', label: 'Mario Rossi', trips: 2, drivenKm: 410, routeKm: 612.8 },
    { key: 'd2', label: 'Luca Verdi', trips: 1, drivenKm: 95, routeKm: 90 },
  ]);
  expect(totals(rows, 'vehicle').map((t) => [t.label, t.trips])).toEqual([
    ['FX 391 EY', 2],
    ['GA 112 KZ', 1],
  ]);
});

test('the page shows each trip and the totals', async () => {
  mockServer({
    'GET /reports/km': () => ({ status: 200, json: { trips: [row({})], truncated: false } }),
  });
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>
        <Km />
      </SessionProvider>
    </I18nProvider>,
  );
  const byDriver = (await screen.findByRole('heading', { name: 'Per autista' })).closest('div')!;
  expect(within(byDriver).getByText('Mario Rossi')).toBeInTheDocument();
  expect(screen.getAllByText('410').length).toBeGreaterThan(0);
});

test('over 5000 trips the page says the list is cut', async () => {
  mockServer({
    'GET /reports/km': () => ({ status: 200, json: { trips: [row({})], truncated: true } }),
  });
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>
        <Km />
      </SessionProvider>
    </I18nProvider>,
  );
  expect(await screen.findByText(/ne vedi i primi 5000/)).toBeInTheDocument();
});
