import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SessionProvider } from '@/app/session';
import type { Me } from '@/api/schemas';
import { I18nProvider } from '@/i18n/I18n';
import { dmToMetersInput, parseMetersToDm } from '@/lib/format';
import {
  draftOf,
  emptyStop,
  toInput,
  validate,
  type PlanStop,
  type StopDraft,
} from '@/editor/model';
import { StopCard } from '@/editor/StopCard';
import { TripDetailPage } from '@/pages/TripDetail';
import { readStateOf } from '@/trip/read';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Изискванията на мястото, метрите от пода и „Letta“ в офиса (SPEC инв. 86). */

afterEach(() => vi.unstubAllGlobals());

test('metres of loading floor: same rules as the server, tenths of a metre, 0,1–13,6', () => {
  expect(parseMetersToDm('6')).toBe(60);
  expect(parseMetersToDm(' 6,5 ')).toBe(65);
  expect(parseMetersToDm('13.6')).toBe(136);
  expect(parseMetersToDm('0,1')).toBe(1);
  for (const bad of ['0', '13,7', '6,55', '-1', 'sei', '']) expect(parseMetersToDm(bad)).toBeNull();
  expect(dmToMetersInput(65)).toBe('6,5');
  expect(dmToMetersInput(60)).toBe('6');
  expect(dmToMetersInput(null)).toBe('');
});

const plan = (over: Partial<PlanStop> = {}): PlanStop => ({
  kind: 'DELIVERY',
  customerId: null,
  name: 'Brighi Infissi',
  address: 'Via Emilia 9',
  city: 'Forlì',
  postalCode: null,
  province: 'FC',
  country: 'IT',
  requiredAt: null,
  windowFrom: null,
  windowTo: null,
  goodsDescription: null,
  packageCount: null,
  expectedCents: null,
  notes: null,
  ...over,
});

test('the draft keeps requirements in list order and drops unknown ones; metres round-trip', () => {
  const d = draftOf(plan({ needs: ['FORKLIFT', 'HOVERCRAFT', 'TAIL_LIFT'], loadingDm: 65 }));
  expect(d.needs).toEqual(['TAIL_LIFT', 'FORKLIFT']);
  expect(d.loadingM).toBe('6,5');
  const input = toInput(d, '2026-12-08', 1);
  expect(input.needs).toEqual(['TAIL_LIFT', 'FORKLIFT']);
  expect(input.loadingDm).toBe(65);

  const empty = toInput({ ...emptyStop(), name: 'X', address: 'Y' }, '2026-12-08', 1);
  expect(empty.needs).toEqual([]);
  expect(empty.loadingDm).toBeNull();
});

test('an untouched stop goes back as it came: province case and seconds stay, so its version does not move', () => {
  const saved = plan({
    province: 'fc',
    requiredAt: '2026-12-08T07:30:45.000Z',
    windowFrom: '2026-12-08T07:00:00.000Z',
    windowTo: null,
  });
  const d = draftOf(saved);
  const same = toInput(d, '2026-12-08', 1);
  expect(same.province).toBe('fc');
  expect(same.requiredAt).toBe('2026-12-08T07:30:45.000Z');
  expect(same.windowFrom).toBe('2026-12-08T07:00:00.000Z');
  expect(same.windowTo).toBeNull();

  const edited = toInput({ ...d, province: 'bo', requiredAt: '09:15' }, '2026-12-08', 1);
  expect(edited.province).toBe('BO');
  expect(edited.requiredAt).not.toBe(saved.requiredAt);
  const moved = toInput(d, '2026-12-09', 1);
  expect(moved.requiredAt?.startsWith('2026-12-09')).toBe(true);
});

test('a wrong number of metres is a field error before saving', () => {
  const d = { ...emptyStop(), name: 'X', address: 'Y' };
  expect(validate({ ...d, loadingM: '14' }).loading).toBe(true);
  expect(validate({ ...d, loadingM: '6,5' }).loading).toBeUndefined();
  expect(validate({ ...d, loadingM: '' }).loading).toBeUndefined();
});

test('read state: only when the company turned it on, only on a pending stop, never a time', () => {
  const s = { status: 'PENDING' as const, readVersion: 2, version: 2 };
  expect(readStateOf(s, true, true)).toBe('read');
  expect(readStateOf({ ...s, version: 3 }, true, true)).toBe('readOld');
  expect(readStateOf({ ...s, readVersion: null }, true, true)).toBe('unread');
  expect(readStateOf({ ...s, readVersion: null }, false, true)).toBeNull();
  expect(readStateOf({ ...s, status: 'DONE' as const, version: 3 }, true, true)).toBeNull();
  expect(readStateOf(s, true, false)).toBeNull();
});

function Card({ onDraft }: { onDraft: (d: StopDraft) => void }) {
  const [draft, setDraft] = useState<StopDraft>({ ...emptyStop(), name: 'X', address: 'Y' });
  return (
    <StopCard
      index={0}
      count={1}
      draft={draft}
      errors={validate(draft)}
      customers={[]}
      onChange={(d) => {
        setDraft(d);
        onDraft(d);
      }}
      onMove={() => undefined}
      onRemove={() => undefined}
    />
  );
}

test('the dispatcher ticks the requirements and types the metres in the stop editor', async () => {
  let last: StopDraft | null = null;
  render(
    <I18nProvider locale="it">
      <Card onDraft={(d) => (last = d)} />
    </I18nProvider>,
  );
  const group = screen.getByRole('group', { name: 'Caratteristiche' });
  await userEvent.click(within(group).getByRole('checkbox', { name: 'Transpallet' }));
  await userEvent.click(within(group).getByRole('checkbox', { name: 'Sponda idraulica' }));
  await userEvent.type(screen.getByLabelText('Metri di pianale'), '6,5');
  expect(last).not.toBeNull();
  const input = toInput(last!, '2026-12-08', 1);
  expect(input.needs).toEqual(['TAIL_LIFT', 'PALLET_JACK']);
  expect(input.loadingDm).toBe(65);
});

const stop = (id: string, seq: number, over: Record<string, unknown> = {}) => ({
  id,
  seq,
  kind: 'DELIVERY',
  customerId: null,
  name: `Fermata ${seq}`,
  address: 'Via Roma 1',
  city: 'Modena',
  postalCode: null,
  province: 'MO',
  country: 'IT',
  windowFrom: null,
  windowTo: null,
  requiredAt: null,
  notes: null,
  goodsDescription: null,
  packageCount: null,
  expectedCents: null,
  collectedCents: null,
  status: 'PENDING',
  outcomeCode: null,
  outcomeNote: null,
  completedAt: null,
  podEmailedAt: null,
  delayReason: null,
  delayNote: null,
  delayAt: null,
  delayEtaAt: null,
  parcels: [],
  attachments: [],
  needs: [],
  loadingDm: null,
  readVersion: null,
  version: 0,
  ...over,
});

const trip = {
  trip: {
    id: 't1',
    date: '2026-12-08T00:00:00.000Z',
    reference: null,
    status: 'PLANNED',
    driverId: 'd1',
    vehicleId: null,
    trailerId: null,
    notes: null,
    version: 2,
    driver: { id: 'd1', firstName: 'Marco', lastName: 'Bianchi' },
    vehicle: null,
    trailer: null,
    stops: [
      stop('s1', 1, {
        needs: ['PALLET_JACK', 'TAIL_LIFT'],
        loadingDm: 65,
        readVersion: 1,
        version: 1,
      }),
      stop('s2', 2, { readVersion: 0, version: 1 }),
      stop('s3', 3),
    ],
  },
};

const tripPage = (readReceipts: boolean) => {
  mockServer({ 'GET /trips/t1': () => ({ status: 200, json: trip }) });
  const me = { ...ME, company: { ...ME.company, readReceipts } } as Me;
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter initialEntries={['/viaggi/t1']}>
          <Routes>
            <Route path="/viaggi/:id" element={<TripDetailPage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );
};

test('the trip page shows requirements, metres and whether the driver read the latest version', async () => {
  tripPage(true);
  const first = (await screen.findByRole('heading', { name: 'Fermata 1' })).closest('li')!;
  expect(within(first).getByText('Letta')).toBeInTheDocument();
  expect(within(first).getByText('6,5 m di pianale')).toBeInTheDocument();
  const needs = within(first)
    .getAllByRole('listitem')
    .map((x) => x.textContent);
  expect(needs).toEqual(['6,5 m di pianale', 'Sponda idraulica', 'Transpallet']);

  const second = screen.getByRole('heading', { name: 'Fermata 2' }).closest('li')!;
  expect(within(second).getByText('Letta, prima della modifica')).toBeInTheDocument();
  const third = screen.getByRole('heading', { name: 'Fermata 3' }).closest('li')!;
  expect(within(third).getByText('Non ancora letta')).toBeInTheDocument();
});

test('with read receipts off the office sees no read labels at all', async () => {
  tripPage(false);
  await screen.findByRole('heading', { name: 'Fermata 1' });
  expect(screen.queryByText(/Letta/)).not.toBeInTheDocument();
  expect(screen.getByText('6,5 m di pianale')).toBeInTheDocument();
});
