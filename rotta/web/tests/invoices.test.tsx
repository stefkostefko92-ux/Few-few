import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { InvoiceDetail } from '@/pages/InvoiceDetail';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** FatturaPA invoices in the office web (SPEC inv. 71). */
afterEach(() => vi.unstubAllGlobals());

const draft = {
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
  taxableCents: 45_000,
  vatCents: 9_900,
  totalCents: 54_900,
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
    {
      id: 'l1',
      seq: 1,
      tripId: 't1',
      description: 'Trasporto del 01/12/2026: Sassuolo → Modena',
      quantity: 1,
      unitPriceCents: 45_000,
      vatRate: 2200,
      natura: null,
      legalRef: null,
      regime: 'IVA22',
      fuelClass: null as string | null,
      fuel: null as Record<string, unknown> | null,
    },
  ],
  fuelPending: false,
  problems: [] as string[],
};
const page = () =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>
        <MemoryRouter initialEntries={['/fatture/i1']}>
          <Routes>
            <Route path="/fatture/:id" element={<InvoiceDetail />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

test('missing details block issuing and are listed', async () => {
  mockServer({
    'GET /invoices/i1': () => ({
      status: 200,
      json: { invoice: { ...draft, problems: ['cedente.address', 'cessionario.postalCode'] } },
    }),
  });
  page();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Indirizzo della tua azienda');
  expect(alert).toHaveTextContent('CAP del cliente');
  expect(screen.getByRole('button', { name: 'Emetti la fattura' })).toBeDisabled();
});

test('a draft is saved with whole cents and issued after confirmation', async () => {
  const issued = {
    ...draft,
    status: 'ISSUED',
    number: '1/2026',
    fileName: 'IT01234567890_00001.xml',
    issuedAt: '2026-12-02T10:00:00Z',
  };
  const server = mockServer({
    'GET /invoices/i1': [
      () => ({ status: 200, json: { invoice: draft } }),
      () => ({ status: 200, json: { invoice: issued } }),
    ],
    'PUT /invoices/i1': () => ({ status: 200, json: { invoice: draft } }),
    'POST /invoices/i1/issue': () => ({ status: 200, json: { invoice: issued } }),
  });
  page();
  const price = await screen.findByLabelText('Prezzo (IVA esclusa)');
  await userEvent.clear(price);
  await userEvent.type(price, '450,50');
  await userEvent.click(screen.getByLabelText(/Scissione dei pagamenti/));
  await userEvent.click(screen.getByRole('button', { name: 'Emetti la fattura' }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('nota di credito');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Emetti la fattura' }));
  expect(await screen.findByRole('heading', { name: 'Fattura 1/2026' })).toBeInTheDocument();
  const put = server.calls.find((c) => c.key === 'PUT /invoices/i1')?.body as {
    splitPayment: boolean;
    lines: { unitPriceCents: number; regime: string; tripId: string }[];
  };
  expect(put.splitPayment).toBe(true);
  expect(put.lines).toEqual([
    {
      tripId: 't1',
      description: 'Trasporto del 01/12/2026: Sassuolo → Modena',
      quantity: 1,
      unitPriceCents: 45_050,
      regime: 'IVA22',
      fuelClass: null,
    },
  ]);
  expect(screen.getByRole('link', { name: 'Scarica il file XML (FatturaPA)' })).toHaveAttribute(
    'href',
    '/api/v1/invoices/i1/fatturapa.xml',
  );
});

test('saving keeps the form: new line ids from the server do not wipe “Bozza salvata” (M24)', async () => {
  const renumbered = { ...draft, lines: [{ ...draft.lines[0]!, id: 'l9' }] };
  mockServer({
    'GET /invoices/i1': [
      () => ({ status: 200, json: { invoice: draft } }),
      () => ({ status: 200, json: { invoice: renumbered } }),
    ],
    'PUT /invoices/i1': () => ({ status: 200, json: { invoice: renumbered } }),
  });
  page();
  await userEvent.click(await screen.findByRole('button', { name: 'Salva la bozza' }));
  expect(await screen.findByText('Bozza salvata.')).toBeInTheDocument();
  expect(screen.getByLabelText('Prezzo (IVA esclusa)')).toHaveValue('450,00');
});

test('an issue the server refuses after the save says why (M24)', async () => {
  const renumbered = { ...draft, lines: [{ ...draft.lines[0]!, id: 'l9' }] };
  mockServer({
    'GET /invoices/i1': () => ({ status: 200, json: { invoice: renumbered } }),
    'PUT /invoices/i1': () => ({ status: 200, json: { invoice: renumbered } }),
    'POST /invoices/i1/issue': () => ({ status: 409, json: { error: 'FUTURE_DATE' } }),
  });
  page();
  await userEvent.click(await screen.findByRole('button', { name: 'Emetti la fattura' }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Emetti la fattura' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('non può essere futura');
});

test('an incomplete line is marked and nothing is sent (M24)', async () => {
  const server = mockServer({
    'GET /invoices/i1': () => ({ status: 200, json: { invoice: draft } }),
  });
  page();
  const price = await screen.findByLabelText('Prezzo (IVA esclusa)');
  await userEvent.clear(price);
  await userEvent.type(price, '450,5x');
  await userEvent.click(screen.getByRole('button', { name: 'Salva la bozza' }));
  expect(await screen.findByText(/Un importo fino a 50.000/)).toBeInTheDocument();
  expect(price).toHaveAttribute('aria-invalid', 'true');
  expect(server.calls.some((c) => c.key === 'PUT /invoices/i1')).toBe(false);
});

test('an empty due date follows the customer terms; one before the invoice date is refused (M32 review)', async () => {
  const auto = { ...draft, termsDueDate: '2027-01-31', warnings: [] as string[] };
  mockServer({
    'GET /invoices/i1': () => ({ status: 200, json: { invoice: auto } }),
    'PUT /invoices/i1': () => ({ status: 400, json: { error: 'DUE_BEFORE_ISSUE' } }),
  });
  page();
  expect(
    await screen.findByText(/Vuota: 31 gennaio 2027 secondo le condizioni/),
  ).toBeInTheDocument();
  // A new invoice date moves the terms date on save: the old one is no longer shown.
  const issueDate = screen.getByLabelText(/Data della fattura/);
  await userEvent.clear(issueDate);
  await userEvent.type(issueDate, '2026-12-03');
  expect(screen.queryByText(/31 gennaio 2027/)).toBeNull();
  await userEvent.type(screen.getByLabelText(/Scadenza/), '2026-12-01');
  await userEvent.click(screen.getByRole('button', { name: 'Salva la bozza' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('precedere la data della fattura');
});
