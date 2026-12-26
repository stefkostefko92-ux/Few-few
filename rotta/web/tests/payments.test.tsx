import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InvoiceDetail } from '@/pages/InvoiceDetail';
import { Deadlines } from '@/pages/Deadlines';
import type { Me } from '@/api/schemas';
import { todayIso } from '@/lib/format';
import { ME, mockServer } from './helpers';
import { wrap } from './fuel-fixture';

/** Payments on issued invoices and the receivables/payables in Scadenze (SPEC inv. 95). */
afterEach(() => vi.unstubAllGlobals());

const issued = {
  id: 'i1',
  status: 'ISSUED',
  number: '7/2026',
  issueDate: '2026-09-01',
  dueDate: '2026-10-31',
  paymentMethod: 'MP05',
  bollo: false,
  splitPayment: false,
  bolloSuggested: false,
  causale: null,
  taxableCents: 100_000,
  vatCents: 22_000,
  totalCents: 122_000,
  customer: { id: 'c1', name: 'Ceramiche Sassuolo S.p.A.' },
  fileName: 'IT01234567890_00007.xml',
  issuedAt: '2026-09-01T10:00:00Z',
  sentAt: null,
  paidAt: null as string | null,
  dueCents: 122_000,
  paidCents: 20_000,
  outstandingCents: 102_000,
  payments: [{ id: 'p1', paidOn: '2026-09-20', amountCents: 20_000, note: 'Acconto' }],
  warnings: [] as string[],
  lines: [],
  fuelPending: false,
  problems: [] as string[],
};

test('an issued invoice shows due, collected and the rest; a payment is posted in whole cents', async () => {
  const paid = {
    ...issued,
    paidCents: 122_000,
    outstandingCents: 0,
    paidAt: '2026-10-05T00:00:00.000Z',
    payments: [
      ...issued.payments,
      { id: 'p2', paidOn: '2026-10-05', amountCents: 102_000, note: null },
    ],
  };
  const server = mockServer({
    'GET /invoices/i1': [
      () => ({ status: 200, json: { invoice: issued } }),
      () => ({ status: 200, json: { invoice: paid } }),
    ],
    'POST /invoices/i1/payments': [
      () => ({ status: 409, json: { error: 'OVERPAID' } }),
      () => ({ status: 201, json: { invoice: paid } }),
    ],
    'POST /invoices/i1/status': () => ({
      status: 200,
      json: { invoice: { ...issued, sentAt: '2026-09-02T08:00:00Z' } },
    }),
  });
  const user = userEvent.setup();
  wrap(<InvoiceDetail />);
  const panel = (await screen.findByRole('heading', { name: 'Incassi' })).closest('section')!;
  expect(panel).toHaveTextContent('1220,00');
  expect(panel).toHaveTextContent('Acconto');
  expect(within(panel).getByText('Residuo').nextSibling).toHaveTextContent('1020,00');
  expect(screen.queryByLabelText('Pagata')).not.toBeInTheDocument();

  const amount = within(panel).getByLabelText(/Importo incassato/);
  expect(amount).toHaveValue('1020,00');
  await user.clear(amount);
  await user.type(amount, '1020,01');
  await user.click(within(panel).getByRole('button', { name: 'Registra l’incasso' }));
  expect(await within(panel).findByRole('alert')).toHaveTextContent('supera il residuo');
  await user.clear(amount);
  await user.type(amount, '1020,00');
  await user.click(within(panel).getByRole('button', { name: 'Registra l’incasso' }));
  expect(await within(panel).findByText(/Saldata il/)).toBeInTheDocument();
  const posts = server.calls.filter((c) => c.key === 'POST /invoices/i1/payments');
  expect(posts[1]?.body).toEqual({ paidOn: todayIso(), amountCents: 102_000, note: null });

  await user.click(screen.getByLabelText('Inviata allo SdI'));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /invoices/i1/status')?.body).toEqual({
      sent: true,
    }),
  );
});

test('a payment is removed; a due date past 60 days is flagged as indicative', async () => {
  const server = mockServer({
    'GET /invoices/i1': () => ({
      status: 200,
      json: { invoice: { ...issued, dueDate: '2026-12-31', warnings: ['DUE_OVER_60'] } },
    }),
    'DELETE /invoices/i1/payments/p1': () => ({
      status: 200,
      json: { invoice: { ...issued, paidCents: 0, outstandingCents: 122_000, payments: [] } },
    }),
  });
  const user = userEvent.setup();
  wrap(<InvoiceDetail />);
  expect(await screen.findByText(/oltre 60 giorni/)).toHaveTextContent('83-bis');
  await user.click(screen.getByRole('button', { name: 'Elimina l’incasso' }));
  await user.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Elimina l’incasso' }),
  );
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'DELETE /invoices/i1/payments/p1')).toBe(true),
  );
});

const open = (o: object) => ({
  id: 'r1',
  number: '7/2026',
  party: 'Ceramiche Sassuolo S.p.A.',
  issueDate: '2026-09-01',
  dueDate: '2026-10-31',
  outstandingCents: 102_000,
  stage: 'SANCTION',
  daysFromIssue: 95,
  daysOverdue: 35,
  ...o,
});

test('Scadenze: receivables and payables by stage, only for MANAGER and above', async () => {
  const server = mockServer({
    'GET /deadlines': () => ({ status: 200, json: { items: [] } }),
    'GET /receivables': () => ({
      status: 200,
      json: {
        items: [
          open({}),
          open({ id: 'r2', number: '9/2026', stage: 'OPEN', daysFromIssue: 10, daysOverdue: 0 }),
        ],
        truncated: true,
      },
    }),
    'GET /payables': () => ({
      status: 200,
      json: {
        items: [
          open({
            id: 'q1',
            number: 'F-12/A',
            party: 'Rossi Trasporti',
            stage: 'INTEREST',
            daysFromIssue: 70,
          }),
        ],
      },
    }),
  });
  wrap(<Deadlines />);
  const inc = (await screen.findByRole('heading', { name: 'Da incassare' })).closest('section')!;
  const first = (await within(inc).findByText(/7\/2026/)).closest('li')!;
  expect(first).toHaveTextContent('Rischio sanzione');
  expect(first).toHaveTextContent('1020,00');
  expect(
    within(inc)
      .getByText(/9\/2026/)
      .closest('li'),
  ).toHaveTextContent('Nei termini');
  expect(inc).toHaveTextContent('le 500 fatture più vecchie');
  const pay = screen.getByRole('heading', { name: 'Da pagare' }).closest('section')!;
  expect(await within(pay).findByText(/Rossi Trasporti/)).toBeInTheDocument();
  expect(
    within(pay)
      .getByText(/F-12\/A/)
      .closest('li'),
  ).toHaveTextContent('Interessi di mora');
  expect(server.calls.some((c) => c.key === 'GET /receivables')).toBe(true);

  vi.unstubAllGlobals();
  const second = mockServer({ 'GET /deadlines': () => ({ status: 200, json: { items: [] } }) });
  wrap(<Deadlines />, { ...ME, role: 'DISPATCHER' } as Me);
  await vi.waitFor(() => expect(second.calls.some((c) => c.key === 'GET /deadlines')).toBe(true));
  expect(second.calls.some((c) => c.key === 'GET /receivables')).toBe(false);
});
