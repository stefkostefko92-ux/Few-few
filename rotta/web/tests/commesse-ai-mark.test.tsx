import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Commesse } from '@/pages/Commesse';
import { CommessaEditor } from '@/commesse/CommessaEditor';
import { editorDraftOf, stashAiDraft } from '@/commesse/ai-draft';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** The „Da bozza IA“ mark (SPEC inv. 108): sent only when the editor was opened from the draft, shown after. */
afterEach(() => vi.unstubAllGlobals());

const DISPATCHER = { ...ME, role: 'DISPATCHER' } as Me;

const stop = (kind: 'PICKUP' | 'DELIVERY', city: string) => ({
  id: `${kind}-${city}`,
  seq: kind === 'PICKUP' ? 1 : 2,
  kind,
  customerId: null,
  name: `${city} Srl`,
  address: `Via ${city} 1`,
  city,
  postalCode: null,
  province: null,
  country: 'IT',
  windowFrom: null,
  windowTo: null,
  requiredAt: null,
  notes: null,
  goodsDescription: null,
  packageCount: null,
  consignorName: null,
  consignorAddress: null,
  consigneeName: null,
  packaging: null,
  marks: null,
  dangerousGoods: null,
  grossWeightGrams: null,
  expectedCents: null,
});

const commessa = (o: Record<string, unknown> = {}) => ({
  id: 'k1',
  number: 7,
  year: 2026,
  code: '7/2026',
  state: 'DA_PIANIFICARE',
  status: 'OPEN',
  reference: 'PO-551',
  loadDate: '2026-12-10T00:00:00.000Z',
  deliveryDate: null,
  priceCents: 45000,
  notes: null,
  tripId: null,
  version: 1,
  aiDraft: false,
  customerId: 'cu1',
  customer: { id: 'cu1', name: 'Ceramiche Rossi' },
  trip: null,
  stops: [stop('PICKUP', 'Sassuolo'), stop('DELIVERY', 'Milano')],
  ...o,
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

const at = (path: string) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={DISPATCHER}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/commesse" element={<Commesse />} />
            <Route path="/commesse/nuova" element={<CommessaEditor />} />
            <Route path="/commesse/:id" element={<CommessaEditor />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

const draftStop = (kind: 'PICKUP' | 'DELIVERY', city: string) => {
  const { id: _id, seq: _seq, requiredAt: _r, ...rest } = stop(kind, city);
  return { ...rest, palletType: null, palletTypeName: null, palletCount: null };
};

test('108: saving the AI draft sends aiDraft: true; a manual commessa does not', async () => {
  const server = mockServer({
    'GET /customers': () => ({ status: 200, json: CUSTOMERS }),
    'GET /commesse': () => ({ status: 200, json: { commesse: [] } }),
    'POST /commesse': () => ({ status: 201, json: { commessa: commessa({ aiDraft: true }) } }),
  });
  stashAiDraft(
    editorDraftOf({
      draft: {
        customerId: 'cu1',
        reference: 'ORD-9',
        loadDate: '2026-12-10',
        deliveryDate: null,
        priceCents: null,
        notes: null,
        stops: [draftStop('PICKUP', 'Sassuolo'), draftStop('DELIVERY', 'Milano')],
      },
      warnings: [],
      notes: [],
      model: 'claude-opus-5-5',
    }),
  );
  at('/commesse/nuova');
  await userEvent.click(await screen.findByRole('button', { name: /Salva commessa/ }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /commesse')?.body).toMatchObject({
      reference: 'ORD-9',
      aiDraft: true,
    }),
  );
});

test('108: the list shows the mark only on commesse saved from a draft', async () => {
  mockServer({
    'GET /customers': () => ({ status: 200, json: CUSTOMERS }),
    'GET /commesse': () => ({
      status: 200,
      json: {
        commesse: [
          commessa({ aiDraft: true }),
          commessa({ id: 'k2', number: 8, code: '8/2026', aiDraft: false }),
        ],
      },
    }),
  });
  at('/commesse');
  const rows = await screen.findAllByRole('row');
  const ai = rows.find((r) => within(r).queryByText('7/2026'));
  const manual = rows.find((r) => within(r).queryByText('8/2026'));
  expect(within(ai!).getByText('Da bozza IA')).toBeInTheDocument();
  expect(within(manual!).queryByText('Da bozza IA')).toBeNull();
});

test('108: the editor of a commessa saved from a draft shows the mark', async () => {
  mockServer({
    'GET /customers': () => ({ status: 200, json: CUSTOMERS }),
    'GET /commesse/k1': () => ({ status: 200, json: { commessa: commessa({ aiDraft: true }) } }),
  });
  at('/commesse/k1');
  expect(await screen.findByText('Da bozza IA')).toBeInTheDocument();
});
