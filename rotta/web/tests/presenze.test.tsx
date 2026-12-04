import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { Shell } from '@/app/Shell';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Presenze } from '@/pages/Presenze';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery, type Route as MockRoute } from './helpers';

/** Presenze (SPEC инв. 91): решетката, затварянето, поправката с причина и какво вижда консултантът. */

beforeEach(() => {
  // Само часовникът е подменен: заявките и таймерите на react-query вървят нормално.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const on = (role: string): Me => ({ ...(ME as Me), role, payroll: { enabled: true } }) as Me;

const ZERO = {
  drivingMin: 0,
  otherWorkMin: 0,
  availableMin: 0,
  breakMin: 0,
  workMin: 0,
  ordinaryMin: 0,
  overtimeMin: 0,
  nightMin: 0,
  holidayMin: 0,
  sundayMin: 0,
};
const DAY = { ...ZERO, drivingMin: 420, otherWorkMin: 90, workMin: 510, ordinaryMin: 468 };

const GRID_NOV = {
  month: '2026-11',
  closable: true,
  closeBy: '2026-12-31',
  drivers: [
    {
      id: 'd1',
      firstName: 'Mario',
      lastName: 'Rossi',
      payrollCode: 'M001',
      employment: 'EMPLOYEE',
      status: 'OPEN',
      version: 0,
      days: [{ date: '2026-11-02', workMin: 510, source: 'TACHO', warnings: 1 }],
      totals: { ...ZERO, workMin: 510, overtimeMin: 42 },
      warnings: ['NO_BREAK_6H'],
    },
    {
      id: 'd2',
      firstName: 'Luca',
      lastName: 'Bianchi',
      payrollCode: 'M002',
      employment: 'EMPLOYEE',
      status: 'CLOSED',
      version: 1,
      days: [],
      totals: ZERO,
      warnings: [],
    },
  ],
};
const GRID_DEC = { month: '2026-12', closable: false, closeBy: '2027-01-31', drivers: [] };

const DRIVERS = {
  drivers: [
    {
      id: 'd1',
      firstName: 'Mario',
      lastName: 'Rossi',
      active: true,
      payrollCode: 'M001',
      employment: 'EMPLOYEE',
      infoAcknowledged: true,
    },
  ],
};

const MONTH_D1 = {
  driver: {
    id: 'd1',
    firstName: 'Mario',
    lastName: 'Rossi',
    payrollCode: 'M001',
    employment: 'EMPLOYEE',
  },
  month: '2026-11',
  status: 'OPEN',
  version: 0,
  result: {
    days: [
      {
        ...DAY,
        date: '2026-11-02',
        source: 'TACHO',
        adjustWorkMin: 0,
        adjustAvailableMin: 0,
        holiday: false,
        warnings: ['NO_BREAK_6H'],
      },
    ],
    weeks: [{ monday: '2026-11-02', workMin: 510, warnings: [] }],
    totals: DAY,
    warnings: [],
  },
  punches: [
    {
      id: 'p1',
      kind: 'START',
      at: '2026-11-02T06:00:00.000Z',
      source: 'APP',
      reason: null,
      voided: false,
      voidReason: null,
    },
  ],
  adjustments: [],
  closes: [],
  confirmation: null,
};

function base(extra: Record<string, MockRoute | MockRoute[]> = {}) {
  return mockServer({
    'GET /payroll/months/2026-12': () => ({ status: 200, json: GRID_DEC }),
    'GET /payroll/months/2026-11': () => ({ status: 200, json: GRID_NOV }),
    'GET /payroll/drivers': () => ({ status: 200, json: DRIVERS }),
    'GET /payroll/drivers/d1/months/2026-11': () => ({ status: 200, json: MONTH_D1 }),
    ...extra,
  });
}

const renderPage = (me: Me) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <Presenze />
      </SessionProvider>
    </I18nProvider>,
  );

async function toNovember() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Mese precedente' }));
  await screen.findByRole('button', { name: /Rossi Mario/ });
  return user;
}

test('the menu shows Presenze when the module is on; the consultant sees only Presenze and settings', () => {
  const groupsOf = () =>
    within(screen.getByRole('navigation', { name: 'Rotta' }))
      .getAllByRole('group')
      .map((g) => ({
        name: document.getElementById(g.getAttribute('aria-labelledby') ?? '')?.textContent,
        links: within(g)
          .getAllByRole('link')
          .map((a) => (a.textContent ?? '').replace(/[\u{E000}-\u{F8FF}]/gu, '').trim()),
      }));
  const shell = (me: Me) =>
    renderWithQuery(
      <I18nProvider locale="it">
        <SessionProvider me={me}>
          <MemoryRouter>
            <Routes>
              <Route path="*" element={<Shell live={false} />} />
            </Routes>
          </MemoryRouter>
        </SessionProvider>
      </I18nProvider>,
    );

  mockServer({ 'GET /chats': () => ({ status: 200, json: { chats: [] } }) });
  const owner = shell(on('OWNER'));
  expect(groupsOf().find((g) => g.name === 'Amministrazione')?.links).toEqual([
    'Fatture',
    'Margini',
    'Presenze',
  ]);
  owner.unmount();

  const { calls } = mockServer({});
  shell(on('PAYROLL'));
  expect(groupsOf()).toEqual([
    { name: 'Amministrazione', links: ['Presenze'] },
    { name: 'Account', links: ['Impostazioni'] },
  ]);
  // Без чат, лого и сигнали: сървърът би върнал 403 (payrollScope).
  expect(calls).toEqual([]);
});

test('the grid shows hours by day with source and flags; the admin closes a finished month', async () => {
  const { calls } = base({
    'POST /payroll/months/2026-11/close': () => ({
      status: 200,
      json: { month: '2026-11', closed: 1, skipped: 1 },
    }),
  });
  renderPage(on('ADMIN'));
  expect(await screen.findByText('Nessun autista con ore in questo mese.')).toBeInTheDocument();
  const user = await toNovember();

  const cell = screen.getByTitle('Tachigrafo');
  expect(cell).toHaveTextContent('8:30');
  expect(within(cell).getByLabelText('1 segnalazioni')).toBeInTheDocument();
  expect(screen.getByText(/entro il 31 dicembre 2026/)).toBeInTheDocument();
  // Един служител е още отворен — файловете за консултанта не се предлагат (сървърът би дал 409).
  expect(screen.queryByRole('link', { name: /CSV per il consulente/ })).toBeNull();
  expect(
    screen.getByText('CSV ed Excel si scaricano quando il mese è chiuso per tutti i dipendenti.'),
  ).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Chiudi il mese' }));
  const dialog = await screen.findByRole('dialog', { name: 'Chiudere novembre 2026?' });
  // Сигналите на отворения служител: 1 за месеца + 1 в деня.
  expect(
    within(dialog).getByText(
      'Nel mese ci sono 2 segnalazioni indicative: controllale prima di chiudere.',
    ),
  ).toBeInTheDocument();
  const confirm = within(dialog).getByRole('button', { name: 'Chiudi il mese' });
  expect(confirm, 'only after an explicit check').toBeDisabled();
  await user.click(within(dialog).getByRole('checkbox', { name: /Ho controllato le ore/ }));
  await user.click(confirm);
  expect(await screen.findByText('Mese chiuso per 1 autisti.')).toBeInTheDocument();
  expect(calls.some((c) => c.key === 'POST /payroll/months/2026-11/close')).toBe(true);
});

test('the files for the consultant appear once every employee’s month is closed', async () => {
  const closedAll = {
    ...GRID_NOV,
    drivers: GRID_NOV.drivers.map((d) => ({ ...d, status: 'CLOSED', version: 1 })),
  };
  base({ 'GET /payroll/months/2026-11': () => ({ status: 200, json: closedAll }) });
  renderPage(on('MANAGER'));
  await toNovember();
  expect(screen.getByRole('link', { name: /CSV per il consulente/ })).toHaveAttribute(
    'href',
    '/api/v1/payroll/months/2026-11/export.csv',
  );
  expect(screen.getByRole('link', { name: /Excel/ })).toHaveAttribute(
    'href',
    '/api/v1/payroll/months/2026-11/export.xlsx',
  );
  expect(screen.queryByRole('button', { name: 'Chiudi il mese' })).toBeNull();
});

test('the month shows the hours the driver declared with other employers, per week', async () => {
  const month = {
    ...MONTH_D1,
    result: {
      ...MONTH_D1.result,
      weeks: [
        { monday: '2026-10-26', workMin: 510, otherMin: 0, warnings: [] },
        { monday: '2026-11-02', workMin: 2400, otherMin: 1500, warnings: ['WEEK_OVER_60'] },
      ],
    },
  };
  base({ 'GET /payroll/drivers/d1/months/2026-11': () => ({ status: 200, json: month }) });
  renderPage(on('MANAGER'));
  const user = await toNovember();
  await user.click(screen.getByRole('button', { name: /Rossi Mario/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Rossi Mario — novembre 2026' });
  expect(
    within(dialog).getByText('Ore presso altri datori di lavoro (dichiarate dall’autista)'),
  ).toBeInTheDocument();
  const rows = within(dialog).getAllByText(/^Settimana dal /);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toHaveTextContent('25:00');
});

test('the office corrects a punch with a reason; a wrong order says why', async () => {
  const { calls } = base({
    'POST /payroll/punches': [
      () => ({ status: 409, json: { error: 'PUNCH_ORDER' } }),
      () => ({ status: 201, json: { id: 'p2' } }),
    ],
  });
  renderPage(on('MANAGER'));
  const user = await toNovember();
  await user.click(screen.getByRole('button', { name: /Rossi Mario/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Rossi Mario — novembre 2026' });
  expect(within(dialog).getByText('Più di 6 ore senza pausa')).toBeInTheDocument();

  await user.click(within(dialog).getByRole('button', { name: 'Correggi' }));
  expect(within(dialog).getByLabelText('Ora')).toHaveValue('07:00');
  await user.clear(within(dialog).getByLabelText('Ora'));
  await user.type(within(dialog).getByLabelText('Ora'), '06:30');
  // Il primo «Motivo» è quello delle timbrature; il secondo — delle rettifiche.
  const [reason] = within(dialog).getAllByRole('textbox', { name: 'Motivo' });
  await user.type(reason!, 'Orario errato');
  await user.click(within(dialog).getByRole('button', { name: 'Salva la correzione' }));
  expect(await within(dialog).findByText(/Ordine non valido/)).toBeInTheDocument();

  await user.click(within(dialog).getByRole('button', { name: 'Salva la correzione' }));
  await waitFor(() =>
    expect(calls.filter((c) => c.key === 'POST /payroll/punches')).toHaveLength(2),
  );
  expect(calls.filter((c) => c.key === 'POST /payroll/punches')[1]?.body).toEqual({
    driverId: 'd1',
    kind: 'START',
    at: '2026-11-02T05:30:00.000Z',
    reason: 'Orario errato',
    replaces: 'p1',
  });
});

test('the consultant reads only: no closing, no punch form, payroll numbers without inputs', async () => {
  base();
  renderPage(on('PAYROLL'));
  const user = await toNovember();
  expect(screen.queryByRole('button', { name: 'Chiudi il mese' })).not.toBeInTheDocument();
  expect(await screen.findByText('M001 · Dipendente')).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: /Matricola/ })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: /Rossi Mario/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Rossi Mario — novembre 2026' });
  expect(within(dialog).queryByRole('button', { name: 'Aggiungi timbratura' })).toBeNull();
  expect(within(dialog).queryByRole('button', { name: 'Correggi' })).toBeNull();
  expect(within(dialog).queryByRole('checkbox')).toBeNull();
});

test('with the module off the page says who turns it on and asks the server nothing', () => {
  const { calls } = mockServer({});
  renderPage({ ...(ME as Me), role: 'OWNER', payroll: { enabled: false } } as Me);
  expect(screen.getByText(/Lo attiva il titolare in Impostazioni → Paghe/)).toBeInTheDocument();
  expect(calls).toEqual([]);
});
