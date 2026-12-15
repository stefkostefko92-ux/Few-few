import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { TripCosts } from '@/costs/TripCosts';
import { Margins } from '@/pages/Margins';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Trip costs and margins (SPEC inv. 72). */
afterEach(() => vi.unstubAllGlobals());

const wrap = (ui: React.ReactNode) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>
        <MemoryRouter>{ui}</MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

test('a cost is added in whole cents and the margin shows', async () => {
  const server = mockServer({
    'GET /trips/t1/costs': () => ({
      status: 200,
      json: { costs: [], priceCents: 45_000, totalCostCents: 0, marginCents: 45_000 },
    }),
    'POST /trips/t1/costs': () => ({ status: 201, json: { cost: { id: 'k1' } } }),
  });
  wrap(<TripCosts tripId="t1" />);
  await userEvent.selectOptions(await screen.findByLabelText('Voce'), 'TOLL');
  await userEvent.type(screen.getByLabelText('Importo (IVA esclusa)'), '23,50');
  await userEvent.click(screen.getByRole('button', { name: 'Aggiungi costo' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /trips/t1/costs')?.body).toEqual({
      kind: 'TOLL',
      amountCents: 2_350,
      note: null,
    }),
  );
});

test('the margins page shows totals, losses in red and the CSV link', async () => {
  mockServer({
    'GET /reports/margin': () => ({
      status: 200,
      json: {
        rows: [
          {
            id: 't1',
            date: '2026-12-01',
            reference: 'BO-1',
            customer: { id: 'c1', name: 'Ceramiche' },
            priceCents: 10_000,
            km: 100,
            totalCostCents: 12_000,
            marginCents: -2_000,
            marginPermille: -200,
            revenuePerKmCents: 100,
            costPerKmCents: 120,
          },
        ],
        totals: {
          trips: 1,
          unpriced: 0,
          revenueCents: 10_000,
          costCents: 12_000,
          marginCents: -2_000,
        },
        byCustomer: [
          {
            customerId: 'c1',
            name: 'Ceramiche',
            trips: 1,
            revenueCents: 10_000,
            costCents: 12_000,
            marginCents: -2_000,
          },
        ],
        byVehicle: [],
        trailers: [],
        truncated: false,
      },
    }),
  });
  wrap(<Margins />);
  expect(await screen.findByText('Per cliente')).toBeInTheDocument();
  expect(screen.getAllByText('-20 %')[0]).toHaveClass('text-danger');
  expect(screen.getByRole('link', { name: 'Scarica CSV' }).getAttribute('href')).toMatch(
    /\/api\/v1\/reports\/margin\?from=\d{4}-\d{2}-01&to=\d{4}-\d{2}-\d{2}&format=csv/,
  );
});
