import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Fleet } from '@/pages/Fleet';
import { Margins } from '@/pages/Margins';
import { mockServer } from './helpers';
import { wrap } from './fuel-fixture';

/**
 * Fuel cards and tolls outside their page (SPEC inv. 103): the margin with the imported costs and the Euro class
 * of the truck in the fleet.
 */
afterEach(() => vi.unstubAllGlobals());

const vehicle = (o: object) => ({
  vehicleId: 'v1',
  plate: 'FX123AB',
  trips: 3,
  revenueCents: 300_000,
  tripCostCents: 20_000,
  maintenanceCents: 0,
  fuelCardCents: 0,
  tollCents: 0,
  dieselMl: 0,
  dieselMlPer100Km: null,
  overlap: [],
  marginCents: 280_000,
  ...o,
});
const margin = (byVehicle: object[]) => ({
  'GET /reports/margin': () => ({
    status: 200,
    json: {
      rows: [],
      totals: { trips: 0, unpriced: 0, revenueCents: 0, costCents: 0, marginCents: 0 },
      byCustomer: [],
      byVehicle,
      trailers: [],
      truncated: false,
    },
  }),
});

test('margin: imported fuel and tolls get their columns, litres per 100 km, and a possible double count is said', async () => {
  mockServer(
    margin([
      vehicle({
        fuelCardCents: 120_000,
        tollCents: 8_420,
        dieselMl: 1_200_000,
        dieselMlPer100Km: 30_500,
        overlap: ['TOLL'],
        marginCents: 151_580,
      }),
      vehicle({ vehicleId: 'v2', plate: 'GG456CD', marginCents: 280_000 }),
    ]),
  );
  wrap(<Margins />);
  const panel = (await screen.findByRole('heading', { name: 'Per mezzo' })).closest('section')!;
  expect(within(panel).getByRole('columnheader', { name: 'Carte carburante' })).toBeVisible();
  expect(within(panel).getByRole('columnheader', { name: 'Litri/100 km' })).toBeVisible();
  const row = within(panel).getByText('FX123AB').closest('tr')!;
  expect(row).toHaveTextContent('1200,00');
  expect(row).toHaveTextContent('84,20');
  expect(row).toHaveTextContent('30,5');
  expect(within(row).getByText('Possibile doppio conteggio')).toHaveClass('sr-only');
  expect(within(panel).getByText('GG456CD').closest('tr')).toHaveTextContent('—');
  expect(within(panel).getByRole('note')).toHaveTextContent(
    'Possibile doppio conteggio: FX123AB (Pedaggi).',
  );
});

test('margin: without imported costs the table stays as before', async () => {
  mockServer(margin([vehicle({})]));
  wrap(<Margins />);
  const panel = (await screen.findByRole('heading', { name: 'Per mezzo' })).closest('section')!;
  expect(within(panel).queryByRole('columnheader', { name: 'Carte carburante' })).toBeNull();
  expect(within(panel).queryByRole('note')).toBeNull();
});

test('fleet: the Euro class is chosen for a truck and shown in the list; empty means not indicated', async () => {
  const server = mockServer({
    'GET /vehicles': () => ({
      status: 200,
      json: {
        items: [
          {
            id: 'v1',
            plate: 'FX123AB',
            description: null,
            active: true,
            massKg: 44_000,
            euroClass: 'EURO6',
          },
        ],
      },
    }),
    'POST /vehicles': (b) => ({
      status: 201,
      json: { item: { id: 'v2', active: true, ...(b as object) } },
    }),
    'GET /drivers': () => ({ status: 200, json: { drivers: [] } }),
  });
  const user = userEvent.setup();
  wrap(<Fleet />);
  expect(await screen.findByText(/44\.000 kg/)).toHaveTextContent('Euro VI');
  await user.click(screen.getByRole('button', { name: 'Aggiungi mezzo' }));
  const dialog = await screen.findByRole('dialog');
  await user.type(within(dialog).getByLabelText(/Targa/), 'GG456CD');
  const euro = within(dialog).getByLabelText(/Classe Euro/) as HTMLSelectElement;
  expect(euro.value).toBe('');
  expect(within(euro).getByRole('option', { name: 'Non indicata' })).toBeInTheDocument();
  await user.selectOptions(euro, 'EURO5');
  await user.click(within(dialog).getByRole('button', { name: 'Salva' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /vehicles')?.body).toEqual({
      plate: 'GG456CD',
      description: null,
      massKg: null,
      euroClass: 'EURO5',
    }),
  );
});
