import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { leaveTo } from '@/lib/leave';
import { BillingConfig } from '@/master/BillingConfig';
import { Payments } from '@/master/Payments';
import { Subscription } from '@/pages/Subscription';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Абонаментът през Revolut в уеба (SPEC инв. 66): суми само от сървъра, изход само към Revolut. */

vi.mock('@/lib/leave', () => ({ leaveTo: vi.fn() }));
beforeEach(() => vi.mocked(leaveTo).mockClear());
afterEach(() => vi.unstubAllGlobals());

const OWNER = { ...ME, role: 'OWNER' } as Me;
const ADMIN = { ...ME, role: 'ADMIN' } as Me;
const MASTER = { ...ME, company: null, companies: [], role: null, platformAdmin: true } as Me;
const PAYMENT_ID = '0b9f6d2e-6c1a-4f0e-9a51-0d6c2f3e4a5b';

const billing = {
  enabled: true,
  subscription: { kind: 'trial', until: '2026-12-20T10:00:00.000Z' },
  maxDrivers: null,
  drivers: 3,
  terms: null,
  buyer: { vatNumber: 'IT01234567890', billingName: 'Trasporti Esempio Srl', billingAddress: '' },
  plans: [
    { id: 'p-small', maxDrivers: 2, months: 1, priceCents: 2_900 },
    { id: 'p-year', maxDrivers: 10, months: 12, priceCents: 99_000 },
  ],
  payments: [],
};

const page = (me: Me, path = '/abbonamento') =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter initialEntries={[path]}>
          <Subscription />
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );
const master = (ui: React.ReactNode) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={MASTER}>{ui}</SessionProvider>
    </I18nProvider>,
  );

test('the owner prices a plan on the server and leaves only for Revolut', async () => {
  const server = mockServer({
    'GET /billing': () => ({ status: 200, json: billing }),
    'POST /billing/quote': () => ({
      status: 200,
      json: {
        quote: {
          netCents: 99_000,
          vatCents: 0,
          totalCents: 99_000,
          regime: 'REVERSE_CHARGE',
          viesName: 'TRASPORTI ESEMPIO SRL',
          vatNumber: 'IT01234567890',
        },
      },
    }),
    'POST /billing/checkout': () => ({
      status: 201,
      json: {
        paymentId: PAYMENT_ID,
        checkoutUrl: 'https://sandbox-checkout.revolut.com/payment-link/x',
      },
    }),
  });
  page(OWNER);
  const small = await screen.findByRole('radio', { name: /Fino a 2 autisti/ });
  expect(small).toBeDisabled();
  expect(screen.getByText('Hai più autisti attivi')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('radio', { name: /Fino a 10 autisti/ }));
  await userEvent.type(screen.getByLabelText('Sede legale'), 'Via Roma 1, Milano');
  await userEvent.click(screen.getByRole('button', { name: /Calcola il totale/ }));
  const quote = await screen.findByTestId('quote');
  expect(quote).toHaveTextContent(/Inversione contabile/);
  expect(quote).toHaveTextContent(/TRASPORTI ESEMPIO SRL/);
  await userEvent.click(within(quote).getByRole('button', { name: /Paga con Revolut/ }));
  await vi.waitFor(() =>
    expect(leaveTo).toHaveBeenCalledWith('https://sandbox-checkout.revolut.com/payment-link/x'),
  );
  const body = {
    planId: 'p-year',
    vatNumber: 'IT01234567890',
    billingName: 'Trasporti Esempio Srl',
    billingAddress: 'Via Roma 1, Milano',
  };
  expect(server.calls.find((c) => c.key === 'POST /billing/quote')?.body).toEqual(body);
  expect(server.calls.find((c) => c.key === 'POST /billing/checkout')?.body).toEqual(body);
});

test('a checkout address outside Revolut is refused; the VIES answer is explained', async () => {
  mockServer({
    'GET /billing': () => ({ status: 200, json: billing }),
    'POST /billing/quote': [
      () => ({ status: 409, json: { error: 'VAT_NOT_SUPPORTED' } }),
      () => ({
        status: 200,
        json: {
          quote: {
            netCents: 99_000,
            vatCents: 19_800,
            totalCents: 118_800,
            regime: 'BG_VAT',
            viesName: null,
            vatNumber: 'BG208725180',
          },
        },
      }),
    ],
    'POST /billing/checkout': () => ({
      status: 201,
      json: { paymentId: PAYMENT_ID, checkoutUrl: 'https://revolut.example.invalid/pay' },
    }),
  });
  page(OWNER);
  await userEvent.click(await screen.findByRole('radio', { name: /Fino a 10 autisti/ }));
  await userEvent.type(screen.getByLabelText('Sede legale'), 'Via Roma 1, Milano');
  await userEvent.click(screen.getByRole('button', { name: /Calcola il totale/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/partita IVA UE valida/);
  await userEvent.click(screen.getByRole('button', { name: /Calcola il totale/ }));
  expect(await screen.findByTestId('quote')).toHaveTextContent(/IVA bulgara al 20/);
  await userEvent.click(screen.getByRole('button', { name: /Paga con Revolut/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/Revolut non risponde/);
  expect(leaveTo).not.toHaveBeenCalled();
});

test('with terms: pay only after ticking them; the version goes with the order', async () => {
  const terms = {
    version: '2026-12',
    conditionsUrl: 'https://rotta.test/condizioni.pdf',
    dpaUrl: 'https://rotta.test/dpa.pdf',
  };
  const server = mockServer({
    'GET /billing': () => ({ status: 200, json: { ...billing, terms } }),
    'POST /billing/quote': () => ({
      status: 200,
      json: {
        quote: {
          netCents: 99_000,
          vatCents: 0,
          totalCents: 99_000,
          regime: 'REVERSE_CHARGE',
          viesName: null,
          vatNumber: 'IT01234567890',
        },
      },
    }),
    'POST /billing/checkout': () => ({
      status: 201,
      json: { paymentId: PAYMENT_ID, checkoutUrl: 'https://checkout.revolut.com/payment-link/y' },
    }),
  });
  page(OWNER);
  await userEvent.click(await screen.findByRole('radio', { name: /Fino a 10 autisti/ }));
  await userEvent.type(screen.getByLabelText('Sede legale'), 'Via Roma 1, Milano');
  await userEvent.click(screen.getByRole('button', { name: /Calcola il totale/ }));
  const quote = await screen.findByTestId('quote');
  expect(quote).toHaveTextContent('non addebitata');
  expect(quote).toHaveTextContent(
    'Fattura a: Trasporti Esempio Srl, IT01234567890, Via Roma 1, Milano',
  );
  const pay = within(quote).getByRole('button', { name: /Paga con Revolut/ });
  expect(pay).toBeDisabled();
  expect(within(quote).getByRole('link', { name: /Condizioni di abbonamento/ })).toHaveAttribute(
    'target',
    '_blank',
  );
  await userEvent.click(within(quote).getByRole('checkbox', { name: /versione 2026-12/ }));
  await userEvent.click(pay);
  await vi.waitFor(() =>
    expect(leaveTo).toHaveBeenCalledWith('https://checkout.revolut.com/payment-link/y'),
  );
  expect(server.calls.find((c) => c.key === 'POST /billing/checkout')?.body).toMatchObject({
    termsVersion: '2026-12',
  });
});

test('a company without end date is told it needs no subscription', async () => {
  mockServer({
    'GET /billing': () => ({
      status: 200,
      json: { ...billing, subscription: { kind: 'unlimited', until: null } },
    }),
  });
  page(OWNER);
  expect(await screen.findByText(/non serve un abbonamento/)).toBeInTheDocument();
  expect(screen.queryByRole('radiogroup', { name: 'Scegli il piano' })).not.toBeInTheDocument();
});

test('an admin sees plans and payments but cannot pay', async () => {
  mockServer({
    'GET /billing': () => ({
      status: 200,
      json: {
        ...billing,
        payments: [
          {
            id: PAYMENT_ID,
            status: 'COMPLETED',
            createdAt: '2026-12-01T10:00:00.000Z',
            completedAt: '2026-12-01T10:01:00.000Z',
            months: 12,
            maxDrivers: 10,
            netCents: 99_000,
            vatCents: 0,
            totalCents: 99_000,
            vatRegime: 'REVERSE_CHARGE',
            periodFrom: '2026-12-20T10:00:00.000Z',
            periodTo: '2027-12-20T10:00:00.000Z',
            invoiceNumber: '0000000123',
            invoiceDate: '2026-12-03T00:00:00.000Z',
          },
        ],
      },
    }),
  });
  page(ADMIN);
  expect(await screen.findByText('Solo il titolare può pagare l’abbonamento.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Calcola il totale/ })).not.toBeInTheDocument();
  expect(screen.getByText('Pagato')).toBeInTheDocument();
  expect(screen.getByText(/0000000123/)).toBeInTheDocument();
});

test('back from Revolut: one check of that payment, then the answer', async () => {
  const server = mockServer({
    'GET /billing': () => ({ status: 200, json: billing }),
    [`POST /billing/payments/${PAYMENT_ID}/check`]: () => ({
      status: 200,
      json: { status: 'COMPLETED', checked: true },
    }),
  });
  page(OWNER, `/abbonamento?pagamento=${PAYMENT_ID}`);
  expect(
    await screen.findByText('Pagamento ricevuto: l’abbonamento è attivo.'),
  ).toBeInTheDocument();
  expect(server.calls.filter((c) => c.key.endsWith('/check'))).toHaveLength(1);
});

test('payments off: the page says how to renew', async () => {
  mockServer({ 'GET /billing': () => ({ status: 200, json: { ...billing, enabled: false } }) });
  page(OWNER);
  expect(await screen.findByText(/scrivi a Carbon Stealth/)).toBeInTheDocument();
  expect(screen.queryByRole('radiogroup', { name: 'Scegli il piano' })).not.toBeInTheDocument();
});

test('master: the Revolut key is sent once with password and code, never shown back', async () => {
  const server = mockServer({
    'GET /master/billing/config': () => ({
      status: 200,
      json: {
        config: {
          environment: 'SANDBOX',
          active: false,
          keySet: false,
          webhook: false,
          disputes: false,
        },
        terms: null,
        builtInTerms: {
          version: '2026-12',
          conditionsUrl: 'https://rotta.test/legale/condizioni-abbonamento-2026-12.pdf',
          dpaUrl: 'https://rotta.test/legale/accordo-art28-2026-12.pdf',
        },
        webhookUrl: 'https://rotta.test/api/revolut/webhook',
      },
    }),
    'PUT /master/billing/config': [
      () => ({ status: 400, json: { error: 'REVOLUT_KEY' } }),
      () => ({
        status: 200,
        json: {
          config: {
            environment: 'SANDBOX',
            active: true,
            keySet: true,
            webhook: true,
            disputes: true,
          },
        },
      }),
    ],
  });
  master(<BillingConfig />);
  expect(await screen.findByText(/rotta\.test\/api\/revolut\/webhook/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('checkbox', { name: 'Pagamenti online attivi' }));
  await userEvent.type(screen.getByLabelText('Chiave segreta'), 'sk_sandbox_wrong');
  const reauth = async () => {
    await userEvent.click(screen.getByRole('button', { name: /Salva/ }));
    const auth = await screen.findByRole('dialog', { name: 'Conferma con password e codice' });
    await userEvent.type(within(auth).getByLabelText('Password attuale'), 'pw');
    await userEvent.type(within(auth).getByLabelText('Codice'), '123456');
    await userEvent.click(within(auth).getByRole('button', { name: /Conferma/ }));
  };
  await reauth();
  expect(await screen.findByRole('alert')).toHaveTextContent(/non accetta questa chiave/);
  await reauth();
  expect(await screen.findByText('Salvato.')).toBeInTheDocument();
  const puts = server.calls.filter((c) => c.key === 'PUT /master/billing/config');
  expect(puts[0]?.body).toEqual({
    environment: 'SANDBOX',
    active: true,
    secret: 'sk_sandbox_wrong',
    password: 'pw',
    totpCode: '123456',
  });
  expect(screen.getByLabelText('Chiave segreta')).toHaveValue('');
});

test('master: to invoice within 5 days, with the buyer’s data', async () => {
  const due = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const row = {
    id: PAYMENT_ID,
    status: 'COMPLETED',
    createdAt: '2026-12-01T10:00:00.000Z',
    completedAt: '2026-12-01T10:01:00.000Z',
    months: 12,
    maxDrivers: 10,
    netCents: 99_000,
    vatCents: 0,
    totalCents: 99_000,
    vatRegime: 'REVERSE_CHARGE',
    periodFrom: null,
    periodTo: null,
    invoiceNumber: null,
    invoiceDate: null,
    companyId: 'c1',
    companyName: 'Autotrasporti Bianchi Srl',
    vatNumber: 'IT01234567890',
    billingName: 'Autotrasporti Bianchi Srl',
    billingAddress: 'Via Emilia 10, Bologna',
    viesName: 'AUTOTRASPORTI BIANCHI SRL',
    viesAddress: null,
    viesRequestId: 'WAPIAAAAZ123',
    viesCheckedAt: '2026-12-01T10:00:00.000Z',
    environment: 'PRODUCTION',
    revolutOrderId: 'ord-1',
    reviewReason: null,
    invoicedAt: null,
    refundedAt: null,
    invoiceDue: due,
  };
  const server = mockServer({
    'GET /master/billing/payments': () => ({ status: 200, json: { payments: [row] } }),
    'GET /master/billing/disputes': () => ({ status: 200, json: { disputes: [] } }),
    [`POST /master/billing/payments/${PAYMENT_ID}/invoice`]: () => ({
      status: 200,
      json: { ok: true },
    }),
  });
  master(<Payments />);
  await userEvent.click(await screen.findByRole('button', { name: /Segna fatturato/ }));
  const dialog = await screen.findByRole('dialog', { name: /Fattura — Autotrasporti Bianchi Srl/ });
  expect(dialog).toHaveTextContent('WAPIAAAAZ123');
  expect(dialog).toHaveTextContent(/Inversione contabile/);
  await userEvent.type(within(dialog).getByLabelText('Numero della fattura'), '0000000123');
  await userEvent.click(within(dialog).getByRole('button', { name: /Segna fatturato/ }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key.endsWith('/invoice'))?.body).toMatchObject({
      invoiceNumber: '0000000123',
    }),
  );
});
