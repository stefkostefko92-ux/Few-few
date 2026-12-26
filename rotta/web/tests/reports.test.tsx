import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Reports } from '@/pages/Reports';
import { ReportAlerts } from '@/reports/ReportAlerts';
import { emitReportSignal } from '@/lib/reportSignals';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Driver reports in the office: the page, the popup and its sound (SPEC inv. 81). */
const sound = vi.hoisted(() => ({ play: vi.fn(), notify: vi.fn() }));
vi.mock('@/lib/alertSound', () => ({
  playAlert: sound.play,
  notifyDesktop: sound.notify,
  useSoundLeader: () => () => true,
}));

beforeEach(() => {
  sound.play.mockReset();
  sound.notify.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

const DISPATCHER = { ...ME, role: 'DISPATCHER' } as Me;
const VIEWER = { ...ME, role: 'VIEWER' } as Me;
const MUTED = { ...ME, role: 'DISPATCHER', prefs: { ...ME.prefs, alertSound: false } } as Me;

const report = (o: object) => ({
  id: 'r1',
  kind: 'DELAY',
  driver: { id: 'd1', name: 'Mario Rossi' },
  trip: { id: 't1', reference: 'RT-12', date: '2026-12-03' },
  stop: { id: 's1', name: 'Magazzino Nord', city: 'Bergamo' },
  meta: { reason: 'TRAFFIC', minutes: 30, etaAt: '2026-12-03T10:30:00.000Z' },
  note: 'coda in A4',
  reportedAt: '2026-12-03T09:00:00.000Z',
  takenAt: null,
  takenBy: null,
  ...o,
});
const CHECKLIST = report({
  id: 'r2',
  kind: 'CHECKLIST',
  stop: null,
  meta: { issues: 2, critical: 1 },
  note: null,
  failedItems: [
    { text: 'Freni', critical: true, note: 'rumore' },
    { text: 'Pulizia cabina', critical: false, note: null },
  ],
});
const page = (reports: object[], next: string | null = null) => ({
  status: 200,
  json: { reports, next },
});
const summary = (open: number) => () => ({ status: 200, json: { open } });

const wrap = (me: Me, ui: ReactNode) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter>{ui}</MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

test('the open tab shows what the driver sent; a dispatcher takes a report', async () => {
  const server = mockServer({
    'GET /reports': () => page([report({}), CHECKLIST]),
    'GET /reports/summary': summary(2),
    'POST /reports/r1/take': () => ({ status: 200, json: { ok: true } }),
  });
  wrap(DISPATCHER, <Reports />);
  const list = await screen.findByRole('tabpanel');
  const delay = (await within(list).findByText('Ritardo')).closest('li')!;
  expect(delay).toHaveTextContent('Mario Rossi');
  expect(delay).toHaveTextContent('Traffico, circa 30 min');
  expect(delay).toHaveTextContent('«coda in A4»');
  expect(delay).toHaveTextContent('Magazzino Nord (Bergamo)');
  expect(within(delay).getByRole('link', { name: 'Viaggio RT-12' })).toHaveAttribute(
    'href',
    '/viaggi/t1',
  );
  const check = within(list).getByText('Controllo del mezzo').closest('li')!;
  expect(check).toHaveTextContent('Risposte «no»: 2, per la sicurezza: 1');
  expect(check).toHaveTextContent('Freni');
  expect(within(check).getByText('Sicurezza')).toBeInTheDocument();
  expect(await screen.findByRole('tab', { name: 'Aperte · 2' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await userEvent.click(within(delay).getByRole('button', { name: 'Prendo in carico' }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'POST /reports/r1/take')).toBe(true),
  );
});

test('someone else took it first: the page says so', async () => {
  mockServer({
    'GET /reports': () => page([report({})]),
    'GET /reports/summary': summary(1),
    'POST /reports/r1/take': () => ({ status: 409, json: { error: 'ALREADY_TAKEN' } }),
  });
  wrap(DISPATCHER, <Reports />);
  await userEvent.click(await screen.findByRole('button', { name: 'Prendo in carico' }));
  expect(await screen.findByText('Qualcun altro l’ha già presa in carico.')).toBeInTheDocument();
});

test('the taken tab shows who took it; “load more” reads the next page', async () => {
  const server = mockServer({
    'GET /reports': [
      () => page([report({})]),
      () =>
        page(
          [report({ id: 'r9', takenAt: '2026-12-03T09:10:00.000Z', takenBy: 'Giulia Bianchi' })],
          'next-1',
        ),
      () => page([report({ id: 'r8', takenAt: '2026-12-02T08:00:00.000Z', takenBy: null })]),
    ],
    'GET /reports/summary': summary(1),
  });
  wrap(DISPATCHER, <Reports />);
  await screen.findByText('Mario Rossi');
  await userEvent.click(screen.getByRole('tab', { name: /Prese in carico/ }));
  expect(await screen.findByText(/Presa in carico da Giulia Bianchi/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Prendo in carico' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Mostra altre' }));
  expect(await screen.findByText(/^Presa in carico, /)).toBeInTheDocument();
  const reads = server.calls.filter((c) => c.key === 'GET /reports').map((c) => c.search);
  expect(reads).toEqual(['?status=open', '?status=taken', '?status=taken&cursor=next-1']);
});

test('a viewer reads without taking and without the sound settings', async () => {
  mockServer({
    'GET /reports': () => page([report({})]),
    'GET /reports/summary': summary(1),
  });
  wrap(VIEWER, <Reports />);
  await screen.findByText('Mario Rossi');
  expect(screen.queryByRole('button', { name: 'Prendo in carico' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Suono per le nuove segnalazioni')).not.toBeInTheDocument();
});

test('the sound is a preference in the database, not in the browser', async () => {
  const server = mockServer({
    'GET /reports': () => page([]),
    'GET /reports/summary': summary(0),
    'PATCH /me': () => ({ status: 200, json: { prefs: { alertSound: false } } }),
  });
  wrap(DISPATCHER, <Reports />);
  expect(await screen.findByText('Nessuna segnalazione aperta.')).toBeInTheDocument();
  const box = screen.getByLabelText('Suono per le nuove segnalazioni');
  expect(box).toBeChecked();
  await userEvent.click(box);
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'PATCH /me')?.body).toEqual({ alertSound: false }),
  );
});

test('a new report pops up once with one sound; “Hide” removes it, “Take” takes it', async () => {
  const server = mockServer({
    'GET /reports': [() => page([]), () => page([report({})])],
    'POST /reports/r1/take': () => ({ status: 200, json: { ok: true } }),
  });
  const { queryClient } = withClient(DISPATCHER);
  await loaded(queryClient);
  act(() => {
    emitReportSignal('r1');
    void queryClient.invalidateQueries({ queryKey: ['reports'] });
  });
  const card = await screen.findByRole('alert');
  expect(card).toHaveTextContent('Ritardo');
  expect(card).toHaveTextContent('Mario Rossi');
  expect(sound.play).toHaveBeenCalledTimes(1);
  expect(sound.notify).toHaveBeenCalledWith('Nuova segnalazione', 'Ritardo', 'r1');
  await userEvent.click(within(card).getByRole('button', { name: 'Prendo in carico' }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'POST /reports/r1/take')).toBe(true),
  );
  await userEvent.click(within(card).getByRole('button', { name: 'Nascondi' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(sound.play).toHaveBeenCalledTimes(1);
});

test('a refused take (expired subscription) says so in the popup', async () => {
  mockServer({
    'GET /reports': [() => page([]), () => page([report({})])],
    'POST /reports/r1/take': () => ({ status: 402, json: { error: 'SUBSCRIPTION_EXPIRED' } }),
  });
  const { queryClient } = withClient(DISPATCHER);
  await loaded(queryClient);
  act(() => {
    emitReportSignal('r1');
    void queryClient.invalidateQueries({ queryKey: ['reports'] });
  });
  const card = await screen.findByRole('alert');
  await userEvent.click(within(card).getByRole('button', { name: 'Prendo in carico' }));
  expect(
    await within(card).findByText(/Non è stato possibile prenderla in carico/),
  ).toBeInTheDocument();
});

test('muted: the popup still shows, without sound', async () => {
  mockServer({ 'GET /reports': [() => page([]), () => page([report({})])] });
  const { queryClient } = withClient(MUTED);
  await loaded(queryClient);
  act(() => {
    emitReportSignal('r1');
    void queryClient.invalidateQueries({ queryKey: ['reports'] });
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('Ritardo');
  expect(sound.play).not.toHaveBeenCalled();
});

test('a viewer gets no popup and reads nothing for it', async () => {
  const server = mockServer({ 'GET /reports': () => page([report({})]) });
  withClient(VIEWER);
  act(() => emitReportSignal('r1'));
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(server.calls).toEqual([]);
});

/** The first read is over — as it is long before a real signal arrives. */
const loaded = (client: QueryClient) =>
  vi.waitFor(() => expect(client.getQueryData(['reports', 'list', 'open'])).toBeTruthy());

/** The popup with access to its query cache, so the test can play the live stream’s part. */
function withClient(me: Me) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider locale="it">
        <SessionProvider me={me}>
          <MemoryRouter>
            <ReportAlerts />
          </MemoryRouter>
        </SessionProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { queryClient };
}
