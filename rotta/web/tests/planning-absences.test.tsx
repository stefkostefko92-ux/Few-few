import { afterEach, expect, test, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HOUR_PX } from '@/planning/Timeline';
import type { Me } from '@/api/schemas';
import { at, DISPATCHER, detail, laneOf, server, transfer, VIEWER } from './planning-fixtures';

/** Отсъствията в плана (SPEC инв. 92): „Assente“ при шофьора, само периодът; курс в такъв ден — предупреждение. */
afterEach(() => vi.unstubAllGlobals());

const ON = { ...DISPATCHER, payroll: { enabled: true, absences: true } } as Me;
const CALENDAR = {
  enabled: true,
  absences: [{ driverId: 'd2', fromDate: '2026-12-07', toDate: '2026-12-09', minutes: null }],
};
const VERDI = { id: 'd2', firstName: 'Luigi', lastName: 'Verdi' };

test('92: the absent driver shows „Assente“ for the week’s period; planning him warns and does not block', async () => {
  const s = server({
    'GET /absences/calendar': () => ({ status: 200, json: CALENDAR }),
    'POST /planning/commesse': () => ({
      status: 200,
      json: {
        trip: detail({ driverId: 'd2', driver: VERDI }),
        created: true,
        warnings: ['DRIVER_ABSENT'],
      },
    }),
  });
  at('/piano?d=2026-12-08', ON);
  const chip = await screen.findByText('Assente');
  expect(chip.parentElement).toHaveTextContent('Luigi Verdi');
  expect(screen.getAllByText('Assente')).toHaveLength(1);
  expect(s.calls.find((c) => c.key === 'GET /absences/calendar')?.search).toBe(
    '?from=2026-12-07&to=2026-12-13',
  );

  const panel = await screen.findByRole('complementary', { name: 'Commesse da pianificare' });
  await userEvent.click(within(panel).getByRole('button', { name: 'Pianifica 7/2026' }));
  const dialog = await screen.findByRole('dialog', { name: 'Pianifica 7/2026' });
  expect(within(dialog).getByRole('option', { name: 'Luigi Verdi — Assente' })).toBeInTheDocument();
  await userEvent.selectOptions(within(dialog).getByLabelText('Autista'), 'd2');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Pianifica' }));
  expect(
    await screen.findByText('Luigi Verdi risulta assente in questo giorno: verifica il viaggio.'),
  ).toBeInTheDocument();
});

test('92: a trip moved onto an absent driver warns; on a day he works it does not', async () => {
  server({
    'GET /absences/calendar': () => ({ status: 200, json: CALENDAR }),
    'PATCH /trips/t1': () => ({ status: 200, json: { trip: detail() } }),
  });
  at('/piano?d=2026-12-08', ON);
  await screen.findByText('Assente');
  await screen.findByRole('complementary', { name: 'Commesse da pianificare' });
  fireEvent.drop(laneOf('d2'), { clientX: 6 * HOUR_PX + 1, ...transfer('text/rotta-trip', 't1') });
  expect(
    await screen.findByText('Luigi Verdi risulta assente in questo giorno: verifica il viaggio.'),
  ).toBeInTheDocument();

  fireEvent.drop(laneOf('d1'), { clientX: 9 * HOUR_PX + 1, ...transfer('text/rotta-trip', 't1') });
  await waitFor(() =>
    expect(screen.queryByText(/risulta assente in questo giorno/)).not.toBeInTheDocument(),
  );
});

test('92: with the module off, or for a viewer, the plan asks nothing about absences', async () => {
  const off = server({ 'GET /absences/calendar': () => ({ status: 200, json: CALENDAR }) });
  const first = at('/piano?d=2026-12-08', {
    ...DISPATCHER,
    payroll: { enabled: true, absences: false },
  } as Me);
  await screen.findByRole('link', { name: 'AB123CD, 08:00–10:00, 2 fermate' });
  first.unmount();
  vi.unstubAllGlobals();

  const viewer = server({ 'GET /absences/calendar': () => ({ status: 200, json: CALENDAR }) });
  at('/piano?d=2026-12-08', { ...VIEWER, payroll: { enabled: true, absences: true } } as Me);
  await screen.findByRole('link', { name: 'AB123CD, 08:00–10:00, 2 fermate' });
  expect(off.calls.some((c) => c.key === 'GET /absences/calendar')).toBe(false);
  expect(viewer.calls.some((c) => c.key === 'GET /absences/calendar')).toBe(false);
  expect(screen.queryByText('Assente')).not.toBeInTheDocument();
});
