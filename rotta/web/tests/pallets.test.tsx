import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pallets } from '@/pages/Pallets';
import { emptyStop, toInput, validate } from '@/editor/model';
import type { Me } from '@/api/schemas';
import { ME, mockServer } from './helpers';
import { wrap } from './fuel-fixture';

/** Exchange pallets: the stop fields, vouchers, values and what is left to settle (SPEC inv. 100). */
afterEach(() => vi.unstubAllGlobals());

const voucher = (o: Record<string, unknown> = {}) => ({
  id: 'v1',
  direction: 'RECEIVED',
  number: '77/B',
  issuedOn: '2026-06-01',
  dueOn: '2026-12-01',
  obligorName: 'Magazzini Reno Srl',
  obligorTaxId: null,
  obligorEmail: null,
  beneficiaryName: 'Trasporti Esempio Srl',
  beneficiaryTaxId: 'IT01234567890',
  palletType: 'EPAL',
  palletTypeName: null,
  quantity: 10,
  quality: null,
  customerId: null,
  stopId: null,
  status: 'OPEN',
  returnedQty: 2,
  recoveryRequestedOn: null,
  paidCents: null,
  paidOn: null,
  cancelReason: null,
  createdByName: 'Giulia Bianchi',
  missing: ['obligorTaxId', 'obligorEmail'],
  stage: { stage: 'REQUEST_LATE', daysLeft: -4 },
  indicative: { cents: 8470, valueCents: 1059, publishedOn: '2026-09-15' },
  ...o,
});

const settle = {
  id: 's9',
  tripId: 't1',
  kind: 'DELIVERY',
  name: 'Magazzini Reno',
  completedAt: '2026-12-02T08:00:00.000Z',
  palletType: 'EPAL',
  palletTypeName: null,
  palletCount: 12,
  palletsReturned: 9,
  customer: { id: 'c7', name: 'Reno Srl' },
  tripDate: '2026-12-02',
  tripReference: 'R-12',
  missing: 3,
  indicative: null,
};

const modules = (enabled: boolean) => ({
  contractVersion: '2026-12.6',
  modules: [
    {
      module: 'PALLET_VOUCHERS',
      enabled,
      contractVersion: enabled ? '2026-12.6' : null,
      enabledAt: enabled ? '2026-12-06T09:00:00.000Z' : null,
    },
  ],
});

const routes = (extra: Record<string, Parameters<typeof mockServer>[0][string]> = {}) => ({
  'GET /modules': () => ({ status: 200, json: modules(true) }),
  'GET /pallets/vouchers': () => ({ status: 200, json: { vouchers: [voucher()] } }),
  'GET /pallets/to-settle': () => ({ status: 200, json: { stops: [settle] } }),
  'GET /pallets/values': () => ({ status: 200, json: { values: [] } }),
  'GET /customers': () => ({ status: 200, json: { customers: [] } }),
  ...extra,
});

test('editor: pallets go with type and count; “Other” needs the brand; the stop input carries the terms', () => {
  const s = { ...emptyStop(), name: 'Reno', address: 'Via Emilia 1' };
  expect(validate({ ...s, pallets: { ...s.pallets, count: '4' } }).pallets).toBe(true);
  const other = { ...s.pallets, type: 'OTHER' as const, count: '4' };
  expect(validate({ ...s, pallets: other }).pallets).toBe(true);
  expect(validate({ ...s, pallets: { ...other, name: 'CHEP' } }).pallets).toBeUndefined();
  const input = toInput(
    { ...s, pallets: { ...other, name: 'CHEP', terms: 'SOLD' } },
    '2026-12-08',
    1,
  );
  expect(input).toMatchObject({
    palletType: 'OTHER',
    palletTypeName: 'CHEP',
    palletCount: 4,
    palletQuality: null,
    palletTerms: 'SOLD',
  });
  expect(toInput(s, '2026-12-08', 1)).toMatchObject({ palletType: null, palletCount: null });
});

test('vouchers: the stage, what is missing and the indicative value; a return request is sent with its date', async () => {
  const server = mockServer(
    routes({
      'POST /pallets/vouchers/v1/request': (b) => ({
        status: 200,
        json: {
          voucher: voucher({ recoveryRequestedOn: (b as { requestedOn: string }).requestedOn }),
        },
      }),
    }),
  );
  const user = userEvent.setup();
  wrap(<Pallets />);
  const row = (await screen.findByText('77/B')).closest('li')!;
  expect(row).toHaveTextContent(
    'Scaduto da 4 giorni: il valore non si può più chiedere; chiedi la restituzione',
  );
  expect(row).toHaveTextContent('P. IVA o C.F. dell’obbligato, PEC o email dell’obbligato');
  expect(row).toHaveTextContent('Valore indicativo 84,70');
  expect(row).toHaveTextContent('Resi 2 di 10');
  // A received voucher has no PDF of ours.
  expect(within(row).queryByRole('link', { name: 'Apri il PDF' })).toBeNull();
  await user.click(within(row).getByRole('button', { name: 'Restituzione chiesta' }));
  const dialog = await screen.findByRole('dialog');
  await user.click(within(dialog).getByRole('button', { name: 'Conferma' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /pallets/vouchers/v1/request')?.body).toEqual({
      requestedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    }),
  );
});

test('vouchers: an issued one records the request received; late ones without a request are muted; a stale value is flagged', async () => {
  const issued = voucher({
    id: 'v3',
    direction: 'ISSUED',
    number: '4/2026',
    missing: [],
    stage: { stage: 'ON_REQUEST', daysLeft: -5 },
    indicative: { cents: 8470, valueCents: 1059, publishedOn: '2024-09-15' },
  });
  const server = mockServer(
    routes({
      'GET /pallets/vouchers': () => ({ status: 200, json: { vouchers: [issued] } }),
      'POST /pallets/vouchers/v3/request': (b) => ({
        status: 200,
        json: {
          voucher: {
            ...issued,
            recoveryRequestedOn: (b as { requestedOn: string }).requestedOn,
            stage: { stage: 'RETURN', daysLeft: 25 },
          },
        },
      }),
    }),
  );
  const user = userEvent.setup();
  wrap(<Pallets />);
  const row = (await screen.findByText('4/2026')).closest('li')!;
  expect(row).toHaveTextContent('senza richiesta il valore non si può chiedere');
  expect(row).toHaveTextContent('L’ultimo valore inserito ha più di 12 mesi');
  await user.click(within(row).getByRole('button', { name: 'Richiesta ricevuta' }));
  const dialog = await screen.findByRole('dialog', { name: 'Richiesta ricevuta' });
  expect(dialog).toHaveTextContent('Quando hai ricevuto la richiesta di restituzione?');
  await user.click(within(dialog).getByRole('button', { name: 'Conferma' }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'POST /pallets/vouchers/v3/request')).toBe(true),
  );
});

test('to settle: a delivery with pallets missing offers a received voucher, prefilled with the stop', async () => {
  const server = mockServer(
    routes({
      'POST /pallets/vouchers': () => ({ status: 201, json: { voucher: voucher({ id: 'v2' }) } }),
    }),
  );
  const user = userEvent.setup();
  wrap(<Pallets />);
  const row = (await screen.findByText('Magazzini Reno')).closest('li')!;
  expect(row).toHaveTextContent('3 pallet non resi');
  await user.click(within(row).getByRole('button', { name: 'Nuovo buono' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('radio', { name: 'Ricevuto' })).toBeChecked();
  await user.click(within(dialog).getByRole('button', { name: 'Salva' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /pallets/vouchers')?.body).toMatchObject({
      direction: 'RECEIVED',
      palletType: 'EPAL',
      quantity: 3,
      stopId: 's9',
      number: null,
      obligorName: null,
    }),
  );
});

test('issuing without the company tax data names what is missing in the profile', async () => {
  mockServer(
    routes({
      'POST /pallets/vouchers': () => ({
        status: 409,
        json: { error: 'PROFILE_INCOMPLETE', fields: ['email'] },
      }),
    }),
  );
  const user = userEvent.setup();
  wrap(<Pallets />);
  await user.click(await screen.findByRole('button', { name: 'Nuovo buono' }));
  const dialog = await screen.findByRole('dialog');
  await user.click(within(dialog).getByRole('radio', { name: 'Emesso da noi' }));
  await user.type(within(dialog).getByLabelText('Pallet'), '5');
  const beneficiary = within(dialog).getByRole('group', { name: 'Beneficiario' });
  // Our own voucher needs the beneficiary before it goes to the server.
  await user.click(within(dialog).getByRole('button', { name: 'Emetti buono' }));
  expect(within(beneficiary).getAllByText('Controlla i campi evidenziati.').length).toBeGreaterThan(
    0,
  );
  await user.type(within(beneficiary).getByLabelText(/Denominazione/), 'Reno Srl');
  await user.type(within(beneficiary).getByLabelText(/Partita IVA/), 'IT09876543210');
  await user.click(within(dialog).getByRole('button', { name: 'Emetti buono' }));
  expect(
    await within(dialog).findByText(/Nel profilo dell’azienda mancano: PEC o email\./),
  ).toBeInTheDocument();
});

test('a dispatcher records returns but cannot pay, cancel or set market values', async () => {
  mockServer(routes());
  wrap(<Pallets />, { ...ME, role: 'DISPATCHER' } as Me);
  const row = (await screen.findByText('77/B')).closest('li')!;
  expect(within(row).getByRole('button', { name: 'Registra resi' })).toBeInTheDocument();
  expect(within(row).queryByRole('button', { name: 'Segna pagato' })).toBeNull();
  expect(within(row).queryByRole('button', { name: 'Annulla buono' })).toBeNull();
  expect(await screen.findByText('Nessun valore inserito.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Aggiungi valore' })).toBeNull();
});

test('market values: a manager adds one in whole cents with its source', async () => {
  const server = mockServer(
    routes({
      'POST /pallets/values': (b) => ({
        status: 201,
        json: { value: { id: 'pv1', ...(b as object) } },
      }),
    }),
  );
  const user = userEvent.setup();
  wrap(<Pallets />);
  await user.type(await screen.findByLabelText('Valore a pallet (€)'), '10,59');
  await user.clear(screen.getByLabelText('Pubblicato il'));
  await user.type(screen.getByLabelText('Pubblicato il'), '2026-09-15');
  await user.type(screen.getByLabelText('Fonte'), 'Listino EPAL Italia');
  await user.click(screen.getByRole('button', { name: 'Aggiungi valore' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /pallets/values')?.body).toEqual({
      palletType: 'EPAL',
      valueCents: 1059,
      publishedOn: '2026-09-15',
      source: 'Listino EPAL Italia',
    }),
  );
});
