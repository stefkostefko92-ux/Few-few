import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Presenze } from '@/pages/Presenze';
import { partMinutes } from '@/payroll/AbsenceForm';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Отсъствията в Presenze (SPEC инв. 92): кой вижда вида, решенията на ADMIN, въвеждането от офиса. */

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const as = (role: string, absences = true): Me =>
  ({ ...(ME as Me), role, payroll: { enabled: true, absences } }) as Me;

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
  absenceMin: 0,
};
const row = (id: string, firstName: string, lastName: string, employment = 'EMPLOYEE') => ({
  id,
  firstName,
  lastName,
  payrollCode: null,
  employment,
  status: 'OPEN',
  version: 0,
  days: [] as unknown[],
  totals: ZERO,
  warnings: [],
});
const GRID = {
  month: '2026-12',
  closable: false,
  closeBy: '2027-01-31',
  drivers: [
    {
      ...row('d1', 'Mario', 'Rossi'),
      days: [
        { date: '2026-12-02', workMin: 0, absenceMin: 468, source: null, warnings: 0 },
        { date: '2026-12-03', workMin: 240, absenceMin: 120, source: 'APP', warnings: 0 },
      ],
    },
    row('d2', 'Luca', 'Bianchi'),
    row('d3', 'Paolo', 'Neri', 'SELF_EMPLOYED'),
  ],
};
const FULL = [
  {
    id: 'a1',
    driverId: 'd1',
    fromDate: '2026-12-02',
    toDate: '2026-12-02',
    minutes: null,
    kind: 'FERIE',
    protocol: null,
    status: 'REQUESTED',
    origin: 'DRIVER',
  },
  {
    id: 'a2',
    driverId: 'd2',
    fromDate: '2026-12-09',
    toDate: '2026-12-11',
    minutes: null,
    kind: 'MALATTIA',
    protocol: 'PUC-123456',
    status: 'APPROVED',
    origin: 'OFFICE',
  },
];

function base(extra: Parameters<typeof mockServer>[0] = {}) {
  return mockServer({
    'GET /payroll/months/2026-12': () => ({ status: 200, json: GRID }),
    'GET /payroll/drivers': () => ({ status: 200, json: { drivers: [] } }),
    'GET /payroll/absences': () => ({ status: 200, json: { month: '2026-12', absences: FULL } }),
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

test('92: the admin sees kind, protocol, state and origin; approves at once, rejects after confirming', async () => {
  const { calls } = base({
    'POST /payroll/absences/a1/decide': () => ({ status: 200, json: { absence: FULL[0] } }),
  });
  const user = userEvent.setup();
  renderPage(as('ADMIN'));
  const section = (await screen.findByRole('heading', { name: 'Assenze del mese' }))
    .parentElement as HTMLElement;
  const ferie = await within(section).findByRole('row', { name: /Rossi Mario/ });
  expect(ferie).toHaveTextContent('Ferie');
  expect(ferie).toHaveTextContent('Da decidere');
  expect(ferie).toHaveTextContent('Autista (app)');
  expect(ferie).toHaveTextContent('Giornata intera');
  const sick = within(section).getByRole('row', { name: /Bianchi Luca/ });
  expect(sick).toHaveTextContent('Malattia');
  expect(sick).toHaveTextContent('PUC-123456');
  expect(within(sick).queryByRole('button', { name: /^Approva/ })).toBeNull();

  await user.click(within(ferie).getByRole('button', { name: /^Approva: Rossi Mario/ }));
  await waitFor(() =>
    expect(calls.find((c) => c.key === 'POST /payroll/absences/a1/decide')?.body).toEqual({
      approve: true,
    }),
  );
  await user.click(within(ferie).getByRole('button', { name: /^Rifiuta: Rossi Mario/ }));
  const dialog = await screen.findByRole('dialog', { name: /^Rifiuta: Rossi Mario/ });
  await user.click(within(dialog).getByRole('button', { name: 'Rifiuta' }));
  await waitFor(() =>
    expect(
      calls.filter((c) => c.key === 'POST /payroll/absences/a1/decide').map((c) => c.body),
    ).toEqual([{ approve: true }, { approve: false }]),
  );

  // The grid marks the absence by day without the kind; the legend names it.
  expect(screen.getByLabelText('Assenza 7:48')).toBeInTheDocument();
  expect(screen.getByLabelText('Assenza 2:00')).toBeInTheDocument();
  expect(screen.queryByTitle(/Ferie/)).toBeNull();
});

test('92: the manager sees only „Assente“ — no kind, protocol or actions — and is told why', async () => {
  base({
    'GET /payroll/absences': () => ({
      status: 200,
      json: {
        month: '2026-12',
        absences: [
          { id: 'a2', driverId: 'd2', fromDate: '2026-12-09', toDate: '2026-12-11', minutes: null },
        ],
      },
    }),
  });
  renderPage(as('MANAGER'));
  const section = (await screen.findByRole('heading', { name: 'Assenze del mese' }))
    .parentElement as HTMLElement;
  const r = await within(section).findByRole('row', { name: /Bianchi Luca/ });
  expect(r).toHaveTextContent('Assente');
  expect(within(section).queryByRole('columnheader', { name: 'Tipo' })).toBeNull();
  expect(within(section).queryByRole('columnheader', { name: 'Protocollo' })).toBeNull();
  expect(within(section).queryByRole('button')).toBeNull();
  expect(
    within(section).getByText(
      'Vedi solo le assenze approvate, senza il tipo: il tipo lo vedono i ruoli Titolare e Amministratore, il consulente e l’autista.',
    ),
  ).toBeInTheDocument();
});

test('92: the office records an absence — employees only; protocol only for sickness; hours only for one day', async () => {
  const { calls } = base({
    'POST /payroll/absences': [
      () => ({ status: 409, json: { error: 'ABSENCE_OVERLAP' } }),
      () => ({ status: 201, json: { absence: FULL[1] } }),
    ],
  });
  const user = userEvent.setup();
  renderPage(as('OWNER'));
  const form = (await screen.findByRole('heading', { name: 'Registra un’assenza' }))
    .parentElement as HTMLElement;
  const who = within(form).getByLabelText(/^Autista/);
  expect(
    within(who)
      .getAllByRole('option')
      .map((o) => o.textContent),
  ).toEqual(['—', 'Rossi Mario', 'Bianchi Luca']);
  await user.selectOptions(who, 'd2');
  expect(within(form).getByLabelText(/^Ore, se non è un giorno intero/)).toBeInTheDocument();
  expect(within(form).queryByLabelText(/protocollo/)).toBeNull();

  await user.selectOptions(within(form).getByLabelText('Tipo'), 'MALATTIA');
  expect(within(form).queryByLabelText(/^Ore, se non/)).toBeNull();
  const protocol = within(form).getByLabelText(/Numero di protocollo/);
  await user.type(protocol, 'ab');
  const save = within(form).getByRole('button', { name: 'Registra' });
  expect(save, 'a protocol of 2 characters').toBeDisabled();
  await user.clear(protocol);
  await user.type(protocol, 'PUC-123456');
  const from = within(form).getByLabelText(/^Dal/);
  await user.clear(from);
  await user.type(from, '2026-12-09');
  const to = within(form).getByLabelText(/^Al/);
  await user.clear(to);
  await user.type(to, '2026-12-11');
  await user.click(save);
  expect(
    await within(form).findByText('C’è già un’assenza attiva in questi giorni.'),
  ).toBeInTheDocument();
  await user.click(save);
  expect(await within(form).findByText('Assenza registrata.')).toBeInTheDocument();
  expect(calls.filter((c) => c.key === 'POST /payroll/absences')[1]?.body).toEqual({
    driverId: 'd2',
    kind: 'MALATTIA',
    fromDate: '2026-12-09',
    toDate: '2026-12-11',
    protocol: 'PUC-123456',
  });
});

test('92: part-day hours — decimal or h:mm, 15 minutes to 10 hours', () => {
  expect(partMinutes('1,5')).toBe(90);
  expect(partMinutes('1.25')).toBe(75);
  expect(partMinutes('2:30')).toBe(150);
  expect(partMinutes('0,25')).toBe(15);
  expect(partMinutes('10')).toBe(600);
  expect(partMinutes('0,1')).toBeNull();
  expect(partMinutes('10:30')).toBeNull();
  expect(partMinutes('abc')).toBeNull();
});

test('92: with absences off the page asks nothing about them', async () => {
  const { calls } = base();
  renderPage(as('ADMIN', false));
  await screen.findByRole('button', { name: /Rossi Mario/ });
  expect(screen.queryByRole('heading', { name: 'Assenze del mese' })).toBeNull();
  expect(calls.some((c) => c.key === 'GET /payroll/absences')).toBe(false);
});
