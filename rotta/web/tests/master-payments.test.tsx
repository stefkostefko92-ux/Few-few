import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Payments } from '@/master/Payments';
import type { Me } from '@/api/schemas';
import { addDays, todayIso } from '@/lib/format';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Плащанията в мастър панела (SPEC инв. 66): фактура до 5 дни, връщане (цяло или част), кредитно известие. */

afterEach(() => vi.unstubAllGlobals());

const MASTER = { ...ME, company: null, companies: [], role: null, platformAdmin: true } as Me;
const ID = '0b9f6d2e-6c1a-4f0e-9a51-0d6c2f3e4a5b';
/** Срокът идва като календарен ден в Рим (`YYYY-MM-DD`). */
const inDays = (d: number) => addDays(todayIso(), d);

const ROW = {
  id: ID,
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
  refundedCents: null,
  refundedVatCents: null,
  creditNoteNumber: null,
  creditNoteDate: null,
  invoiceDue: null,
  creditNoteDue: null,
};

const render = () =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={MASTER}>
        <Payments />
      </SessionProvider>
    </I18nProvider>,
  );
const list = (rows: object[]) => () => ({ status: 200, json: { payments: rows } });
const noDisputes = () => ({ status: 200, json: { disputes: [] } });

test('master: to invoice within 5 days, with the buyer’s data', async () => {
  const server = mockServer({
    'GET /master/billing/payments': list([{ ...ROW, invoiceDue: inDays(3) }]),
    'GET /master/billing/disputes': noDisputes,
    [`POST /master/billing/payments/${ID}/invoice`]: () => ({ status: 200, json: { ok: true } }),
  });
  render();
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

test('66: a partial refund above the paid amount is stopped; a valid one goes with the amount', async () => {
  const server = mockServer({
    'GET /master/billing/payments': list([ROW]),
    'GET /master/billing/disputes': noDisputes,
    [`POST /master/billing/payments/${ID}/refunded`]: () => ({ status: 200, json: { ok: true } }),
  });
  render();
  await userEvent.click(await screen.findByRole('button', { name: 'Segna rimborsato' }));
  const dialog = await screen.findByRole('dialog', {
    name: /Rimborso — Autotrasporti Bianchi Srl/,
  });
  await userEvent.type(within(dialog).getByLabelText('Motivo'), 'recesso art. 7.1 b');
  const amount = within(dialog).getByLabelText(/Importo rimborsato/);
  await userEvent.type(amount, '1000');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Segna rimborsato' }));
  expect(await within(dialog).findByText('L’importo supera quanto pagato.')).toBeVisible();
  await userEvent.clear(amount);
  await userEvent.type(amount, '300,50');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Segna rimborsato' }));
  const auth = await screen.findByRole('dialog', { name: 'Conferma con password e codice' });
  await userEvent.type(within(auth).getByLabelText('Password attuale'), 'pw');
  await userEvent.type(within(auth).getByLabelText('Codice'), '123456');
  await userEvent.click(within(auth).getByRole('button', { name: /Conferma/ }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key.endsWith('/refunded'))?.body).toEqual({
      reason: 'recesso art. 7.1 b',
      amountCents: 30_050,
      password: 'pw',
      totpCode: '123456',
    }),
  );
});

test('66: a refund on an invoiced payment asks for the credit note, with its amount and VAT', async () => {
  const refunded = {
    ...ROW,
    status: 'REFUNDED',
    vatRegime: 'BG_VAT',
    netCents: 50_000,
    vatCents: 10_000,
    totalCents: 60_000,
    invoiceNumber: '0000000123',
    invoiceDate: '2026-12-02T00:00:00.000Z',
    invoicedAt: '2026-12-02T09:00:00.000Z',
    refundedAt: '2026-12-05T09:00:00.000Z',
    refundedCents: 30_000,
    refundedVatCents: 5_000,
    creditNoteDue: inDays(4),
  };
  const server = mockServer({
    'GET /master/billing/payments': list([refunded]),
    'GET /master/billing/disputes': noDisputes,
    [`POST /master/billing/payments/${ID}/credit-note`]: () => ({
      status: 200,
      json: { ok: true },
    }),
  });
  render();
  expect(await screen.findByText('Note di credito da emettere')).toBeVisible();
  expect(screen.getByText(/rimborsati 300,00/)).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Segna nota di credito' }));
  const dialog = await screen.findByRole('dialog', {
    name: /Nota di credito — Autotrasporti Bianchi Srl/,
  });
  expect(dialog).toHaveTextContent(/Rimborsati 300,00.*di cui IVA 50,00.*Fattura 0000000123/);
  await userEvent.type(within(dialog).getByLabelText('Numero della nota di credito'), 'NC-7');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Segna nota di credito' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key.endsWith('/credit-note'))?.body).toMatchObject({
      creditNoteNumber: 'NC-7',
    }),
  );
});

test('66: the term is a calendar day — due today is not late, yesterday is', async () => {
  mockServer({
    'GET /master/billing/payments': list([
      { ...ROW, invoiceDue: inDays(0) },
      {
        ...ROW,
        id: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
        companyName: 'Trasporti Neri Srl',
        invoiceDue: inDays(-1),
      },
    ]),
    'GET /master/billing/disputes': noDisputes,
  });
  render();
  const rows = await screen.findAllByRole('listitem');
  const bianchi = rows.find((r) => r.textContent?.includes('Autotrasporti Bianchi'))!;
  const neri = rows.find((r) => r.textContent?.includes('Trasporti Neri'))!;
  expect(bianchi).toHaveTextContent(/entro il/);
  expect(neri).toHaveTextContent(/in ritardo dal/);
});

test('66: a credit note already recorded says so, not “check the fields”', async () => {
  mockServer({
    'GET /master/billing/payments': list([
      {
        ...ROW,
        status: 'REFUNDED',
        invoiceNumber: '0000000123',
        invoiceDate: '2026-12-02T00:00:00.000Z',
        invoicedAt: '2026-12-02T09:00:00.000Z',
        refundedAt: '2026-12-05T09:00:00.000Z',
        refundedCents: 99_000,
        refundedVatCents: 0,
        creditNoteDue: inDays(2),
      },
    ]),
    'GET /master/billing/disputes': noDisputes,
    [`POST /master/billing/payments/${ID}/credit-note`]: () => ({
      status: 409,
      json: { error: 'CREDIT_NOTE_EXISTS' },
    }),
  });
  render();
  await userEvent.click(await screen.findByRole('button', { name: 'Segna nota di credito' }));
  const dialog = await screen.findByRole('dialog', { name: /Nota di credito/ });
  await userEvent.type(within(dialog).getByLabelText('Numero della nota di credito'), 'NC-8');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Segna nota di credito' }));
  expect(await within(dialog).findByText('La nota di credito è già registrata.')).toBeVisible();
  expect(within(dialog).queryByText('Controlla i campi evidenziati.')).toBeNull();
});
