import { afterEach, expect, test, vi } from 'vitest';
import { useState } from 'react';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Me } from '@/api/schemas';
import { Commessa as CommessaSchema, type Commessa } from '@/api/commesse';
import { ApplyTariff } from '@/commesse/ApplyTariff';
import { draftsOf, headOf, quoteInputOf } from '@/commesse/form';
import { Tariffs } from '@/pages/Tariffs';
import { QuotePanel } from '@/tariffs/QuotePanel';
import { checkTariff, emptyRule, emptyTariff, toTariffInput } from '@/tariffs/form';
import { ME, mockServer } from './helpers';
import { wrap } from './fuel-fixture';
import { commessa } from './planning-fixtures';

/** Rates: the price lists, the quote in the job editor and “Apply rates” on the chosen jobs (SPEC inv. 98). */
afterEach(() => vi.unstubAllGlobals());

const listino = {
  id: 't1',
  customerId: null,
  name: 'Listino 2026',
  validFrom: '2026-01-01',
  validTo: null,
  minCents: 15_000,
  rules: [
    {
      seq: 1,
      fromCountry: 'IT',
      fromProvince: 'MO',
      toCountry: null,
      toProvince: null,
      maxKm: 250,
      maxKg: null,
      fixedCents: 20_000,
      perKmCents: 120,
      perQuintalCents: 0,
      perExtraStopCents: 0,
    },
  ],
  surcharges: [{ need: 'TAIL_LIFT', cents: 3_000 }],
};

test('form: euros become cents, rules keep their order as seq, empty places are “any”', () => {
  const d = emptyTariff('2026-01-01');
  d.name = ' Listino ';
  d.min = '150';
  d.rules = [
    { ...emptyRule(), fromCountry: 'it', fromProvince: 'mo', fixed: '200', perKm: '1,20' },
    { ...emptyRule(), maxKg: '1500', perQuintal: '9' },
  ];
  d.surcharges.TAIL_LIFT = '30';
  expect(toTariffInput(d)).toEqual({
    customerId: null,
    name: 'Listino',
    validFrom: '2026-01-01',
    validTo: null,
    minCents: 15_000,
    rules: [
      {
        seq: 1,
        fromCountry: 'IT',
        fromProvince: 'MO',
        toCountry: null,
        toProvince: null,
        maxKm: null,
        maxKg: null,
        fixedCents: 20_000,
        perKmCents: 120,
        perQuintalCents: 0,
        perExtraStopCents: 0,
      },
      {
        seq: 2,
        fromCountry: null,
        fromProvince: null,
        toCountry: null,
        toProvince: null,
        maxKm: null,
        maxKg: 1500,
        fixedCents: 0,
        perKmCents: 0,
        perQuintalCents: 900,
        perExtraStopCents: 0,
      },
    ],
    surcharges: [{ need: 'TAIL_LIFT', cents: 3_000 }],
  });
});

test('form: a province abroad, a bad band and an end before the start are flagged', () => {
  const d = emptyTariff('2026-06-01');
  d.name = 'X';
  d.validTo = '2026-05-31';
  const r = { ...emptyRule(), toCountry: 'DE', toProvince: 'MU', maxKm: '0' };
  d.rules = [r];
  const e = checkTariff(d);
  expect(e.dates).toBe(true);
  expect(e.rules[r.key]).toEqual({ toProvince: true, maxKm: true });
});

test('page: the manager sees and edits; an overlap is explained in words', async () => {
  const server = mockServer({
    'GET /tariffs': () => ({ status: 200, json: { tariffs: [listino] } }),
    'GET /customers': () => ({ status: 200, json: { customers: [] } }),
    'POST /tariffs': () => ({ status: 409, json: { error: 'TARIFF_OVERLAP' } }),
  });
  const user = userEvent.setup();
  wrap(<Tariffs />);
  const row = (await screen.findByText('Listino 2026')).closest('li')!;
  expect(row).toHaveTextContent('Tutti i clienti (listino generale)');
  expect(row).toHaveTextContent('1 regola');
  await user.click(screen.getByRole('button', { name: 'Nuovo listino' }));
  const dialog = await screen.findByRole('dialog');
  await user.type(within(dialog).getByLabelText(/Nome del listino/), 'Doppio');
  await user.type(within(dialog).getByLabelText('Fisso (€)'), '100');
  await user.click(within(dialog).getByRole('button', { name: 'Salva' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'Per questo cliente c’è già un listino valido in queste date.',
  );
  expect(server.calls.find((c) => c.key === 'POST /tariffs')?.body).toMatchObject({
    name: 'Doppio',
    rules: [{ seq: 1, fixedCents: 10_000 }],
  });
});

test('page: a dispatcher reads the lists but has no edit buttons', async () => {
  mockServer({
    'GET /tariffs': () => ({ status: 200, json: { tariffs: [listino] } }),
    'GET /customers': () => ({ status: 200, json: { customers: [] } }),
  });
  wrap(<Tariffs />, { ...ME, role: 'DISPATCHER' } as Me);
  await screen.findByText('Listino 2026');
  expect(screen.queryByRole('button', { name: 'Nuovo listino' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Modifica' })).toBeNull();
});

const input = {
  customerId: 'c1',
  date: '2026-12-04',
  stops: [
    { kind: 'PICKUP' as const, country: 'IT', province: 'MO', grossWeightGrams: null, needs: [] },
    { kind: 'DELIVERY' as const, country: 'IT', province: 'MI', grossWeightGrams: null, needs: [] },
  ],
};

test('quote: km unknown asks for the km; with them the lines show and “Use this price” hands the total over', async () => {
  const server = mockServer({
    'POST /tariffs/quote': [
      () => ({ status: 200, json: { quote: { ok: false, error: 'KM_UNKNOWN' } } }),
      () => ({
        status: 200,
        json: {
          quote: {
            ok: true,
            tariff: { id: 't1', name: 'Listino 2026' },
            ruleSeq: 1,
            distanceM: 212_400,
            weightGrams: null,
            lines: [
              { kind: 'FIXED', cents: 20_000 },
              { kind: 'KM', cents: 25_488 },
              { kind: 'SURCHARGE', need: 'TAIL_LIFT', qty: 1, cents: 3_000 },
            ],
            subtotalCents: 48_488,
            totalCents: 48_488,
            minApplied: false,
          },
        },
      }),
    ],
  });
  const onUse = vi.fn();
  const user = userEvent.setup();
  wrap(<QuotePanel input={input} onUse={onUse} />);
  await user.click(screen.getByRole('button', { name: 'Calcola' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Servono i km del percorso');
  await user.type(screen.getByLabelText(/Km del percorso/), '212,4');
  await user.click(screen.getByRole('button', { name: 'Calcola' }));
  expect(await screen.findByText('Chilometri (212,4 km)')).toBeInTheDocument();
  expect(screen.getByText('Sponda idraulica × 1')).toBeInTheDocument();
  expect(server.calls.filter((c) => c.key === 'POST /tariffs/quote')[1]?.body).toEqual({
    ...input,
    km: 212.4,
  });
  await user.click(screen.getByRole('button', { name: 'Usa questo prezzo' }));
  expect(onUse).toHaveBeenCalledWith(48_488);
});

test('quote: a result for an older draft is hidden once the stops change', async () => {
  mockServer({
    'POST /tariffs/quote': () => ({
      status: 200,
      json: {
        quote: {
          ok: true,
          tariff: { id: 't1', name: 'Listino 2026' },
          ruleSeq: 1,
          distanceM: null,
          weightGrams: null,
          lines: [{ kind: 'FIXED', cents: 20_000 }],
          subtotalCents: 20_000,
          totalCents: 20_000,
          minApplied: false,
        },
      },
    }),
  });
  function Draft() {
    const [province, setProvince] = useState('MI');
    const next = { ...input, stops: [input.stops[0]!, { ...input.stops[1]!, province }] };
    return (
      <>
        <button type="button" onClick={() => setProvince('VR')}>
          change
        </button>
        <QuotePanel input={next} onUse={() => undefined} />
      </>
    );
  }
  const user = userEvent.setup();
  wrap(<Draft />);
  await user.click(screen.getByRole('button', { name: 'Calcola' }));
  expect(await screen.findByRole('button', { name: 'Usa questo prezzo' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'change' }));
  expect(screen.queryByRole('button', { name: 'Usa questo prezzo' })).not.toBeInTheDocument();
});

test('quote input: saved coordinates travel only while the address is unchanged', () => {
  const raw = commessa('k1', 7, '2026-12-08', 'Sassuolo', 'Milano');
  const c = CommessaSchema.parse({
    ...raw,
    stops: raw.stops.map((s, i) => ({ ...s, lat: 44.5 + i, lng: 10.8 + i })),
  });
  const drafts = draftsOf(c);
  const same = quoteInputOf(headOf(c), drafts)!;
  expect(same.stops.map((s) => [s.lat, s.lng])).toEqual([
    [44.5, 10.8],
    [45.5, 11.8],
  ]);
  const moved = quoteInputOf(headOf(c), [drafts[0]!, { ...drafts[1]!, address: 'Via Po 2' }])!;
  expect(moved.stops[0]).toMatchObject({ lat: 44.5, lng: 10.8 });
  expect(moved.stops[1]).not.toHaveProperty('lat');
});

test('quote: without customer or date nothing is sent', async () => {
  const server = mockServer({});
  wrap(<QuotePanel input={null} onUse={() => undefined} />);
  expect(screen.getByRole('button', { name: 'Calcola' })).toBeDisabled();
  expect(
    screen.getByText('Scegli il cliente e la data di carico per calcolare.'),
  ).toBeInTheDocument();
  expect(server.calls).toHaveLength(0);
});

test('apply: the priced count and the reasons for the others, by job code', async () => {
  const server = mockServer({
    'POST /commesse/price': () => ({
      status: 200,
      json: {
        results: [
          { id: 'k1', priceCents: 50_000, tariffId: 't1' },
          { id: 'k2', error: 'HAS_PRICE' },
          { id: 'k3', error: 'KM_UNKNOWN' },
          { id: 'k4', error: 'PICKUP_AFTER_DELIVERY' },
        ],
      },
    }),
  });
  const chosen = [
    { id: 'k1', code: '1/2026' },
    { id: 'k2', code: '2/2026' },
    { id: 'k3', code: '3/2026' },
    { id: 'k4', code: '4/2026' },
  ] as Commessa[];
  const user = userEvent.setup();
  wrap(<ApplyTariff chosen={chosen} />);
  await user.click(screen.getByRole('button', { name: 'Applica tariffa' }));
  expect(await screen.findByText(/Prezzo messo su 1 commessa\./)).toHaveTextContent(
    '2/2026 (ha già un prezzo), 3/2026 (km sconosciuti (aprila e inseriscili)), 4/2026 (carico dopo l’ultima consegna)',
  );
  expect(server.calls[0]?.body).toEqual({ ids: ['k1', 'k2', 'k3', 'k4'] });
});

test('apply: over 200 chosen jobs the button is off and says why', () => {
  const server = mockServer({});
  const chosen = Array.from({ length: 201 }, (_, i) => ({ id: `k${i}`, code: `${i}/2026` }));
  wrap(<ApplyTariff chosen={chosen as Commessa[]} />);
  expect(screen.getByRole('button', { name: 'Applica tariffa' })).toBeDisabled();
  expect(screen.getByText('Al massimo 200 commesse alla volta.')).toBeInTheDocument();
  expect(server.calls).toHaveLength(0);
});
