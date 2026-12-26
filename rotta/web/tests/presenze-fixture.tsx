import { afterEach, beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Presenze } from '@/pages/Presenze';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery, type Route as MockRoute } from './helpers';

/** Общото за уеб тестовете на Presenze (SPEC инв. 91): данните на решетката и месеца, сървърът и страницата. */

/** Само часовникът е подменен: заявките и таймерите на react-query вървят нормално. */
export function useFrozenClock() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
}

export const on = (role: string): Me => ({ ...(ME as Me), role, payroll: { enabled: true } }) as Me;

export const ZERO = {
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
export const DAY = { ...ZERO, drivingMin: 420, otherWorkMin: 90, workMin: 510, ordinaryMin: 468 };

export const GRID_NOV = {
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
export const GRID_DEC = { month: '2026-12', closable: false, closeBy: '2027-01-31', drivers: [] };

export const DRIVERS = {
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

export const MONTH_D1 = {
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

export function base(extra: Record<string, MockRoute | MockRoute[]> = {}) {
  return mockServer({
    'GET /payroll/months/2026-12': () => ({ status: 200, json: GRID_DEC }),
    'GET /payroll/months/2026-11': () => ({ status: 200, json: GRID_NOV }),
    'GET /payroll/drivers': () => ({ status: 200, json: DRIVERS }),
    'GET /payroll/drivers/d1/months/2026-11': () => ({ status: 200, json: MONTH_D1 }),
    ...extra,
  });
}

export const renderPage = (me: Me) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <Presenze />
      </SessionProvider>
    </I18nProvider>,
  );

export async function toNovember() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Mese precedente' }));
  await screen.findByRole('button', { name: /Rossi Mario/ });
  return user;
}
