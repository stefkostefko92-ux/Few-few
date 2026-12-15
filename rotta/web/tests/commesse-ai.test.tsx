import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Commesse } from '@/pages/Commesse';
import { CommessaEditor } from '@/commesse/CommessaEditor';
import { editorDraftOf, peekAiDraft } from '@/commesse/ai-draft';
import type { AiDraftAnswer } from '@/api/commesse-draft';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** „Da documento“ (SPEC inv. 108): the draft from the model opens the editor, nothing is saved by itself. */
afterEach(() => vi.unstubAllGlobals());

const DISPATCHER = { ...ME, role: 'DISPATCHER' } as Me;
const VIEWER = { ...ME, role: 'VIEWER' } as Me;

const modules = (on: boolean) => ({
  contractVersion: '2026-12.6',
  modules: [
    {
      module: 'AI_ORDERS',
      enabled: on,
      contractVersion: on ? '2026-12.6' : null,
      enabledAt: on ? '2026-12-06T09:00:00.000Z' : null,
    },
  ],
});
const CUSTOMERS = {
  customers: [
    {
      id: 'cu1',
      name: 'Ceramiche Rossi',
      vatNumber: null,
      email: null,
      phone: null,
      address: null,
      podEmail: false,
    },
  ],
};

const stop = (kind: 'PICKUP' | 'DELIVERY', name: string, o: object = {}) => ({
  kind,
  name,
  address: `Via ${name} 1`,
  city: name,
  postalCode: null,
  province: null,
  country: 'IT',
  windowFrom: null,
  windowTo: null,
  goodsDescription: null,
  packageCount: null,
  grossWeightGrams: null,
  palletType: null,
  palletTypeName: null,
  palletCount: null,
  dangerousGoods: null,
  notes: null,
  ...o,
});

const ANSWER: AiDraftAnswer = {
  draft: {
    customerId: null,
    reference: 'ORD-9',
    loadDate: '2026-12-10',
    deliveryDate: null,
    priceCents: 45050,
    notes: null,
    stops: [
      stop('PICKUP', 'Sassuolo', {
        windowFrom: '2026-12-10T07:00:00.000Z',
        packageCount: 12,
        grossWeightGrams: 800_500,
        palletType: 'EPAL',
        palletCount: 4,
      }),
      stop('DELIVERY', 'Milano'),
    ],
  },
  warnings: [
    { code: 'CUSTOMER_NOT_FOUND' },
    { code: 'BAD_DATE', field: 'deliveryDate' },
    { code: 'BAD_NUMBER', stop: 2, field: 'packageCount' },
    { code: 'STOP_OTHER_DAY', stop: 2, field: 'windowFrom' },
    { code: 'STOP_INCOMPLETE' },
  ],
  notes: ['<b>Prezzo IVA esclusa</b>'],
  model: 'claude-opus-5-5',
};

const at = (path: string, me: Me = DISPATCHER) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/commesse" element={<Commesse />} />
            <Route path="/commesse/nuova" element={<CommessaEditor />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

const base = (on: boolean) => ({
  'GET /commesse': () => ({ status: 200, json: { commesse: [] } }),
  'GET /customers': () => ({ status: 200, json: CUSTOMERS }),
  'GET /modules': () => ({ status: 200, json: modules(on) }),
});

test('108: the draft becomes editor fields; times are in Rome; warnings follow their stop', () => {
  const d = editorDraftOf(ANSWER);
  expect(d.head).toEqual({
    customerId: '',
    reference: 'ORD-9',
    loadDate: '2026-12-10',
    deliveryDate: '',
    price: '450,50',
    notes: '',
  });
  const [pickup, delivery] = d.stops;
  expect(pickup).toMatchObject({
    kind: 'PICKUP',
    name: 'Sassuolo',
    windowFrom: '08:00',
    packages: '12',
    weightKg: '800,5',
    pallets: { type: 'EPAL', count: '4', name: '' },
  });
  expect(d.byStop[delivery!.key]).toEqual([
    { code: 'BAD_NUMBER', stop: 2, field: 'packageCount' },
    { code: 'STOP_OTHER_DAY', stop: 2, field: 'windowFrom' },
  ]);
  expect(d.general.map((w) => w.code)).toEqual([
    'CUSTOMER_NOT_FOUND',
    'BAD_DATE',
    'STOP_INCOMPLETE',
  ]);
  const empty = editorDraftOf({ ...ANSWER, draft: { ...ANSWER.draft, stops: [] } });
  expect(empty.stops.map((s) => s.kind)).toEqual(['PICKUP', 'DELIVERY']);
});

test('108: module off or a VIEWER → no “Da documento”', async () => {
  mockServer(base(false));
  const { unmount } = at('/commesse');
  expect(await screen.findByRole('link', { name: /Nuova commessa/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Da documento/ })).not.toBeInTheDocument();
  unmount();
  mockServer(base(true));
  at('/commesse', VIEWER);
  expect(await screen.findByText(/Nessuna commessa/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Da documento/ })).not.toBeInTheDocument();
});

test('108: email text → the editor is filled, marked as AI, warnings by the fields; nothing is saved', async () => {
  const server = mockServer({
    ...base(true),
    'POST /commesse/draft': () => ({ status: 200, json: ANSWER }),
  });
  at('/commesse');
  await userEvent.click(await screen.findByRole('button', { name: /Da documento/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Commessa da un documento' });
  await userEvent.click(within(dialog).getByRole('radio', { name: 'Testo dell’email' }));
  await userEvent.click(within(dialog).getByRole('button', { name: /Prepara la bozza/ }));
  expect(within(dialog).getByText('Scegli un PDF o incolla il testo dell’email.')).toBeVisible();
  expect(server.calls.some((c) => c.key === 'POST /commesse/draft')).toBe(false);

  await userEvent.type(within(dialog).getByLabelText('Testo dell’email'), '  Ordine 9  ');
  await userEvent.click(within(dialog).getByRole('button', { name: /Prepara la bozza/ }));

  expect(
    await screen.findByText('Bozza proposta dall’IA: controlla ogni campo prima di salvare.'),
  ).toBeInTheDocument();
  expect(server.calls.find((c) => c.key === 'POST /commesse/draft')?.body).toEqual({
    text: 'Ordine 9',
  });
  expect(screen.getByLabelText('Riferimento del cliente')).toHaveValue('ORD-9');
  expect(screen.getByLabelText(/Prezzo/)).toHaveValue('450,50');
  expect(
    screen.getByText('Cliente non trovato in anagrafica: sceglilo dall’elenco.'),
  ).toBeInTheDocument();
  expect(screen.getByText('Data o ora non valida: il campo è vuoto.')).toBeInTheDocument();
  expect(
    screen.getByText(/Una fermata senza nome o senza indirizzo non è stata inserita/),
  ).toBeInTheDocument();
  // The stop's warnings say which stop they belong to.
  const stopList = screen.getByRole('list', { name: 'Fermata 2: da controllare' });
  expect(stopList).toHaveTextContent('Colli — Numero fuori dai limiti: il campo è vuoto.');
  expect(stopList).toHaveTextContent(
    'Orario da — Il documento indica per questa fermata un giorno diverso dalla commessa: l’orario non è stato inserito.',
  );
  expect(screen.getByText('Fermata 2: da controllare')).toBeVisible();
  // The model's remark is text, never HTML, and is marked as coming from the customer's document.
  expect(screen.getByText('<b>Prezzo IVA esclusa</b>')).toBeInTheDocument();
  expect(
    screen.getByRole('region', { name: 'Dal documento del cliente, non verificato dall’ufficio' }),
  ).toHaveTextContent('<b>Prezzo IVA esclusa</b>');
  expect(document.querySelector('b')).toBeNull();
  expect(server.calls.some((c) => c.key === 'POST /commesse')).toBe(false);
  // Read once: the draft is not kept for a later „Nuova commessa“.
  expect(peekAiDraft()).toBeNull();
});

test('108: a PDF goes raw as application/pdf; too big is said before sending', async () => {
  mockServer({
    ...base(true),
    'POST /commesse/draft': () => ({ status: 429, json: { error: 'AI_DAILY_LIMIT' } }),
  });
  at('/commesse');
  await userEvent.click(await screen.findByRole('button', { name: /Da documento/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Commessa da un documento' });
  const input = within(dialog).getByLabelText('Ordine in PDF (fino a 10 MB)');

  const big = new File(['%PDF-'], 'grande.pdf', { type: 'application/pdf' });
  Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
  await userEvent.upload(input, big);
  await userEvent.click(within(dialog).getByRole('button', { name: /Prepara la bozza/ }));
  expect(within(dialog).getByText('Il PDF supera 10 MB.')).toBeVisible();
  const fetchMock = vi.mocked(fetch);
  expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/commesse/draft'))).toBe(false);

  await userEvent.upload(input, new File(['%PDF-1.7 ordine'], 'ordine.pdf', { type: '' }));
  await userEvent.click(within(dialog).getByRole('button', { name: /Prepara la bozza/ }));
  expect(
    await within(dialog).findByText(
      'L’azienda ha raggiunto il numero massimo di documenti per oggi. Riprova domani.',
    ),
  ).toBeVisible();
  const sent = fetchMock.mock.calls.find(([u]) => String(u).includes('/commesse/draft'));
  const init = sent?.[1];
  expect((init?.headers as Record<string, string>)['Content-Type']).toBe('application/pdf');
  expect(init?.body).toBeInstanceOf(Blob);
  expect(screen.queryByText(/Bozza proposta dall’IA/)).not.toBeInTheDocument();
});
