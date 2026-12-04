import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { ReactNode } from 'react';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Customers } from '@/pages/Customers';
import { Fleet } from '@/pages/Fleet';
import { InvoiceDetail } from '@/pages/InvoiceDetail';
import { Invoices } from '@/pages/Invoices';
import { FuelIncidence } from '@/master/FuelIncidence';
import { vehicleFuelClass } from '@/lib/fuel';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Делът на горивото във фактурата в уеба (SPEC инв. 90; чл. 83-bis, ал. 5-bis DL 112/2008). */
afterEach(() => vi.unstubAllGlobals());

const wrap = (ui: ReactNode, me: Me = ME as Me) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter initialEntries={['/fatture/i1']}>
          <Routes>
            <Route path="/fatture/:id" element={ui} />
            <Route path="*" element={ui} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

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

test('fleet: the truck’s mass gives the MIT class; a wrong mass is said and nothing is sent', async () => {
  const server = mockServer({
    'GET /vehicles': () => ({
      status: 200,
      json: {
        items: [{ id: 'v1', plate: 'FX123AB', description: null, active: true, massKg: 44_000 }],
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
  expect(await screen.findByText(/44\.000 kg/)).toHaveTextContent('Classe D');
  await user.click(screen.getByRole('button', { name: 'Aggiungi mezzo' }));
  const dialog = await screen.findByRole('dialog');
  await user.type(within(dialog).getByLabelText(/Targa/), 'GG456CD');
  const mass = within(dialog).getByLabelText(/Massa complessiva a pieno carico/);
  await user.type(mass, '400');
  await user.click(within(dialog).getByRole('button', { name: 'Salva' }));
  expect(await within(dialog).findByText('Un numero intero da 500 a 60.000.')).toBeInTheDocument();
  expect(server.calls.some((c) => c.key === 'POST /vehicles')).toBe(false);
  await user.clear(mass);
  await user.type(mass, '18.000');
  expect(within(dialog).getByText(/Classe C\./)).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Salva' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /vehicles')?.body).toEqual({
      plate: 'GG456CD',
      description: null,
      massKg: 18_000,
    }),
  );
});

const customer = {
  id: 'c1',
  name: 'Ceramiche Sassuolo S.p.A.',
  vatNumber: null,
  email: null,
  phone: null,
  address: null,
  podEmail: false,
};

test('contracts: only MANAGER and above see them', async () => {
  mockServer({ 'GET /customers': () => ({ status: 200, json: { customers: [customer] } }) });
  wrap(<Customers />, { ...ME, role: 'DISPATCHER' } as Me);
  expect(await screen.findByText('Ceramiche Sassuolo S.p.A.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Contratto' })).not.toBeInTheDocument();
});

test('contracts: missing letters are said, “not written” is one click, the server’s refusal is explained', async () => {
  const server = mockServer({
    'GET /customers': () => ({ status: 200, json: { customers: [customer] } }),
    'GET /customers/c1/contracts': () => ({ status: 200, json: { contracts: [] } }),
    'POST /customers/c1/contracts': [
      () => ({ status: 409, json: { error: 'CONTRACT_EXISTS' } }),
      (b) => ({
        status: 201,
        json: { contract: { id: 'k1', createdAt: '2026-12-04T10:00:00Z', ...(b as object) } },
      }),
    ],
  });
  const user = userEvent.setup();
  wrap(<Customers />);
  await user.click(await screen.findByRole('button', { name: 'Contratto' }));
  const dialog = await screen.findByRole('dialog');
  expect(await within(dialog).findByText(/Nessun contratto registrato/)).toBeInTheDocument();
  await user.click(within(dialog).getByLabelText('In forma scritta'));
  for (const l of ['a', 'b', 'c', 'd', 'e']) {
    await user.click(within(dialog).getByLabelText(`Lettera ${l}`));
  }
  expect(within(dialog).getByText(/Mancano le lettere c-bis, e-bis/)).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Registra il contratto' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'Esiste già un contratto valido da questa data.',
  );
  await user.click(within(dialog).getByRole('button', { name: 'Segna come non scritto' }));
  expect(within(dialog).getByLabelText('In forma scritta')).not.toBeChecked();
  expect(within(dialog).queryByText(/Mancano le lettere/)).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Registra il contratto' }));
  await vi.waitFor(() =>
    expect(server.calls.filter((c) => c.key === 'POST /customers/c1/contracts')).toHaveLength(2),
  );
  const body = server.calls.filter((c) => c.key === 'POST /customers/c1/contracts')[1]?.body as {
    written: boolean;
    elements: string[];
    note: string | null;
  };
  expect(body).toMatchObject({ written: false, elements: ['a', 'b', 'c', 'd', 'e'], note: null });
});

test('master: MIT values in basis points, saved and deleted only with password and code', async () => {
  const server = mockServer({
    'GET /master/fuel-incidence': () => ({
      status: 200,
      json: {
        items: [
          {
            id: 'f1',
            year: 2026,
            quarter: 4,
            fuelClass: 'D',
            minBp: 2_050,
            maxBp: 2_400,
            sourceUrl: 'https://www.mit.gov.it/',
            publishedOn: '2026-11-30',
            updatedAt: '2026-12-01T10:00:00Z',
          },
        ],
      },
    }),
    'PUT /master/fuel-incidence': [
      () => ({ status: 401, json: { error: 'REAUTH_FAILED' } }),
      (b) => ({
        status: 200,
        json: { item: { id: 'f2', updatedAt: '2026-12-04T10:00:00Z', ...(b as object) } },
      }),
    ],
    'DELETE /master/fuel-incidence/f1': () => ({ status: 200, json: { ok: true } }),
  });
  const user = userEvent.setup();
  wrap(<FuelIncidence />, { ...ME, platformAdmin: true } as Me);
  expect(await screen.findByText(/20,50\s?% – 24,00\s?%/)).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Anno'), '2027');
  await user.selectOptions(screen.getByLabelText('Trimestre'), '1');
  await user.selectOptions(screen.getByLabelText('Classe'), 'C');
  await user.type(screen.getByLabelText(/Minima/), '25');
  await user.type(screen.getByLabelText(/Massima/), '20,5');
  await user.type(screen.getByLabelText(/Fonte/), 'http://www.mit.gov.it/');
  await user.click(screen.getByRole('button', { name: 'Salva il valore' }));
  expect(screen.getByText('La minima non può superare la massima.')).toBeInTheDocument();
  expect(screen.getByText('Un link che inizia con https://')).toBeInTheDocument();
  expect(server.calls.some((c) => c.key === 'PUT /master/fuel-incidence')).toBe(false);
  await user.clear(screen.getByLabelText(/Minima/));
  await user.type(screen.getByLabelText(/Minima/), '18,75');
  await user.clear(screen.getByLabelText(/Fonte/));
  await user.type(screen.getByLabelText(/Fonte/), 'https://www.mit.gov.it/');
  // „HTTPS://“ is refused as in the database CHECK.
  await user.clear(screen.getByLabelText(/Fonte/));
  await user.type(screen.getByLabelText(/Fonte/), 'HTTPS://www.mit.gov.it/');
  await user.click(screen.getByRole('button', { name: 'Salva il valore' }));
  expect(screen.getByText('Un link che inizia con https://')).toBeInTheDocument();
  await user.clear(screen.getByLabelText(/Fonte/));
  await user.type(screen.getByLabelText(/Fonte/), 'https://www.mit.gov.it/');
  await user.click(screen.getByRole('button', { name: 'Salva il valore' }));
  expect(server.calls.some((c) => c.key === 'PUT /master/fuel-incidence')).toBe(false);

  const dialog = await screen.findByRole('dialog', { name: 'Conferma con password e codice' });
  await user.type(within(dialog).getByLabelText('Password attuale'), 'pw');
  await user.type(within(dialog).getByLabelText('Codice'), '123456');
  await user.click(within(dialog).getByRole('button', { name: /Conferma/ }));
  expect(await within(dialog).findByText('Password o codice non corretti.')).toBeInTheDocument();
  await user.type(within(dialog).getByLabelText('Codice'), '654321');
  await user.click(within(dialog).getByRole('button', { name: /Conferma/ }));
  expect(await screen.findByText('Valore salvato.')).toBeInTheDocument();
  const puts = server.calls.filter((c) => c.key === 'PUT /master/fuel-incidence');
  expect(puts).toHaveLength(2);
  expect(puts[1]!.body).toEqual({
    year: 2027,
    quarter: 1,
    fuelClass: 'C',
    minBp: 1_875,
    maxBp: 2_050,
    sourceUrl: 'https://www.mit.gov.it/',
    publishedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    password: 'pw',
    totpCode: '654321',
  });

  // Deleting: the confirmation, then password and code; the id is in the path, the rest in the body.
  await user.click(screen.getByRole('button', { name: 'Elimina il valore' }));
  const confirm = await screen.findByRole('dialog', { name: 'Elimina il valore' });
  await user.click(within(confirm).getByRole('button', { name: 'Elimina il valore' }));
  const again = await screen.findByRole('dialog', { name: 'Conferma con password e codice' });
  await user.type(within(again).getByLabelText('Password attuale'), 'pw');
  await user.type(within(again).getByLabelText('Codice'), '111222');
  await user.click(within(again).getByRole('button', { name: /Conferma/ }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'DELETE /master/fuel-incidence/f1')?.body).toEqual({
      password: 'pw',
      totpCode: '111222',
    }),
  );
});

test('the class limits are the same as on the server: the boundary stays in the lower class', () => {
  expect(vehicleFuelClass(3_500)).toBe('A');
  expect(vehicleFuelClass(3_501)).toBe('B');
  expect(vehicleFuelClass(12_000)).toBe('B');
  expect(vehicleFuelClass(26_000)).toBe('C');
  expect(vehicleFuelClass(26_001)).toBe('D');
  expect(vehicleFuelClass(null)).toBeNull();
});
