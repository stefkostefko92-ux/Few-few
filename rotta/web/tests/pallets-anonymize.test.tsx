import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pallets } from '@/pages/Pallets';
import type { Me } from '@/api/schemas';
import { ME, mockServer } from './helpers';
import { wrap } from './fuel-fixture';

/** A closed voucher can be anonymised by ADMIN+ (SPEC inv. 100; GDPR arts. 16–17). */
afterEach(() => vi.unstubAllGlobals());

const closed = (o: Record<string, unknown> = {}) => ({
  id: 'v2',
  direction: 'RECEIVED',
  number: 'R-1',
  issuedOn: '2026-11-01',
  dueOn: '2027-05-01',
  obligorName: 'Mario Rossi',
  obligorTaxId: 'RSSMRA80A01H501U',
  obligorEmail: null,
  beneficiaryName: null,
  beneficiaryTaxId: null,
  palletType: 'EPAL',
  palletTypeName: null,
  quantity: 3,
  quality: null,
  customerId: null,
  stopId: null,
  status: 'CANCELLED',
  returnedQty: 0,
  recoveryRequestedOn: null,
  paidCents: null,
  paidOn: null,
  cancelReason: 'Errore',
  createdByName: 'Giulia Bianchi',
  anonymizedAt: null,
  missing: [],
  stage: null,
  indicative: null,
  ...o,
});

const routes = (v: ReturnType<typeof closed>) => ({
  'GET /modules': () => ({
    status: 200,
    json: {
      contractVersion: '2026-12.6',
      modules: [
        {
          module: 'PALLET_VOUCHERS',
          enabled: true,
          contractVersion: '2026-12.6',
          enabledAt: '2026-12-06T09:00:00.000Z',
        },
      ],
    },
  }),
  'GET /pallets/vouchers': () => ({ status: 200, json: { vouchers: [v] } }),
  'GET /pallets/to-settle': () => ({ status: 200, json: { stops: [] } }),
  'GET /pallets/values': () => ({ status: 200, json: { values: [] } }),
  'POST /pallets/vouchers/v2/anonymize': () => ({ status: 200, json: { ok: true } }),
});

test('an admin anonymises a closed voucher after confirming', async () => {
  const server = mockServer(routes(closed()));
  const user = userEvent.setup();
  wrap(<Pallets />, { ...ME, role: 'ADMIN' } as Me);
  await user.click(await screen.findByRole('button', { name: 'Rendi anonimo' }));
  expect(screen.getByText(/Nome, partita IVA o codice fiscale, email/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Conferma' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /pallets/vouchers/v2/anonymize')?.body).toEqual(
      {},
    ),
  );
});

test('a manager does not see it; an anonymised voucher says so and has no button', async () => {
  mockServer(routes(closed()));
  const { unmount } = wrap(<Pallets />, { ...ME, role: 'MANAGER' } as Me);
  expect(await screen.findByText(/R-1/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Rendi anonimo' })).toBeNull();
  unmount();
  vi.unstubAllGlobals();
  mockServer(
    routes(
      closed({
        obligorName: null,
        obligorTaxId: null,
        cancelReason: 'anonimizzato',
        createdByName: 'anonimizzato',
        anonymizedAt: '2026-12-06T10:00:00.000Z',
      }),
    ),
  );
  wrap(<Pallets />, { ...ME, role: 'ADMIN' } as Me);
  expect(await screen.findByText('Dati personali resi anonimi')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Rendi anonimo' })).toBeNull();
});
