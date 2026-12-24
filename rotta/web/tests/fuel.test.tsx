import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InvoiceDetail } from '@/pages/InvoiceDetail';
import { Invoices } from '@/pages/Invoices';
import { mockServer } from './helpers';
import { wrap } from './fuel-fixture';

/**
 * Делът на горивото във фактурата в уеба (SPEC инв. 90; чл. 83-bis, ал. 5-bis DL 112/2008): черновата, издадената
 * фактура и списъкът. Камионът, договорът и стойностите на MIT са във `fuel-setup.test.tsx`.
 */
afterEach(() => vi.unstubAllGlobals());

const fuel = (status: string, over: Record<string, unknown> = {}) => ({
  status,
  fuelClass: 'D',
  bp: null,
  period: '2026-Q4',
  quotaCents: null,
  ...over,
});
const line = (id: string, seq: number, f: ReturnType<typeof fuel> | null, fuelClass = 'D') => ({
  id,
  seq,
  tripId: `t${seq}`,
  description: `Trasporto ${seq}`,
  quantity: 1,
  unitPriceCents: 100_000,
  vatRate: 2200,
  natura: null,
  legalRef: null,
  regime: 'IVA22',
  fuelClass,
  fuel: f,
});
const invoice = (over: Record<string, unknown> = {}) => ({
  id: 'i1',
  status: 'DRAFT',
  number: null,
  issueDate: '2026-12-02',
  dueDate: null,
  paymentMethod: 'MP05',
  bollo: false,
  splitPayment: false,
  bolloSuggested: false,
  causale: null,
  taxableCents: 200_000,
  vatCents: 44_000,
  totalCents: 244_000,
  customer: { id: 'c1', name: 'Ceramiche Sassuolo S.p.A.' },
  fileName: null,
  issuedAt: null,
  sentAt: null,
  paidAt: null,
  dueCents: 0,
  paidCents: 0,
  outstandingCents: 0,
  payments: [] as { id: string; paidOn: string; amountCents: number; note: string | null }[],
  warnings: [] as string[],
  lines: [
    line('l1', 1, fuel('OK', { bp: 2_050, quotaCents: 20_500 })),
    line('l2', 2, fuel('MIT_MISSING', { fuelClass: 'C' }), 'C'),
  ],
  fuelPending: false,
  problems: [] as string[],
  ...over,
});

test('draft: the share computed by the server, what is missing, and the class sent with the save', async () => {
  const server = mockServer({
    'GET /invoices/i1': () => ({ status: 200, json: { invoice: invoice() } }),
    'PUT /invoices/i1': () => ({ status: 200, json: { invoice: invoice() } }),
  });
  const user = userEvent.setup();
  wrap(<InvoiceDetail />);
  expect(await screen.findByText(/Di cui quota carburante 205,00/)).toHaveTextContent(
    /20,50\s?%, classe D, T4\/2026/,
  );
  expect(
    screen.getByText(/manca il valore minimo MIT per la classe C, T4\/2026/),
  ).toBeInTheDocument();
  const classes = screen.getAllByLabelText('Classe MIT del veicolo');
  expect(classes).toHaveLength(2);
  await user.selectOptions(classes[1]!, 'B');
  expect(
    screen.getByText('La quota carburante si ricalcola quando salvi la bozza.'),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Salva la bozza' }));
  await screen.findByText('Bozza salvata.');
  const put = server.calls.find((c) => c.key === 'PUT /invoices/i1')?.body as {
    lines: { fuelClass: string | null }[];
  };
  expect(put.lines.map((l) => l.fuelClass)).toEqual(['D', 'B']);
});

test('draft: a line without fuel requirement shows no class; a line without a trip sends no class', async () => {
  const free = { ...line('l3', 3, null, 'A'), tripId: null };
  const server = mockServer({
    'GET /invoices/i1': () => ({
      status: 200,
      json: { invoice: invoice({ lines: [line('l1', 1, fuel('NOT_REQUIRED')), free] }) },
    }),
    'PUT /invoices/i1': () => ({ status: 200, json: { invoice: invoice() } }),
  });
  const user = userEvent.setup();
  wrap(<InvoiceDetail />);
  await screen.findAllByLabelText('Descrizione');
  expect(screen.queryByLabelText('Classe MIT del veicolo')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Salva la bozza' }));
  await screen.findByText('Bozza salvata.');
  const put = server.calls.find((c) => c.key === 'PUT /invoices/i1')?.body as {
    lines: { fuelClass: string | null }[];
  };
  expect(put.lines.map((l) => l.fuelClass)).toEqual(['D', null]);
});

test('issued with a pending share: the notice and the line say so, nothing to edit', async () => {
  mockServer({
    'GET /invoices/i1': () => ({
      status: 200,
      json: {
        invoice: invoice({
          status: 'ISSUED',
          number: '7/2026',
          fileName: 'IT01234567890_00007.xml',
          issuedAt: '2026-12-02T10:00:00Z',
          fuelPending: true,
        }),
      },
    }),
  });
  wrap(<InvoiceDetail />);
  expect(
    await screen.findByText(/valuta con il tuo consulente se e come integrarla/),
  ).toBeInTheDocument();
  expect(screen.getByText(/Di cui quota carburante 205,00/)).toBeInTheDocument();
  expect(screen.getByText('Quota carburante non indicata')).toBeInTheDocument();
  expect(screen.queryByLabelText('Classe MIT del veicolo')).not.toBeInTheDocument();
});

test('list: the pending invoices are marked and can be shown alone', async () => {
  const listed = (id: string, number: string, fuelPending: boolean) => ({
    ...invoice({ id, number, status: 'ISSUED', fuelPending }),
    lines: [],
  });
  mockServer({
    'GET /invoices': () => ({
      status: 200,
      json: { invoices: [listed('i1', '1/2026', true), listed('i2', '2/2026', false)] },
    }),
  });
  const user = userEvent.setup();
  wrap(<Invoices />);
  expect(await screen.findByText('2/2026')).toBeInTheDocument();
  expect(screen.getAllByText('Carburante da completare')).toHaveLength(1);
  const only = screen.getByRole('button', { name: /Solo carburante da completare \(1\)/ });
  expect(only).toHaveAttribute('aria-pressed', 'false');
  await user.click(only);
  expect(only).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('1/2026')).toBeInTheDocument();
  expect(screen.queryByText('2/2026')).not.toBeInTheDocument();
});
