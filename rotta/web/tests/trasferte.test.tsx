import { expect, test } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '@/api/schemas';
import { ME } from './helpers';
import {
  DRIVERS,
  MONTH_D1,
  base,
  renderPage,
  toNovember,
  useFrozenClock,
} from './presenze-fixture';

/**
 * Командировките в Presenze (SPEC инв. 93): предложението по ден в месеца на шофьора, поправката с причина,
 * анулирането и отметката „Trasfertista“. Без включен модул уебът не пита сървъра за тях.
 */

useFrozenClock();

const withTrasferte = (role: string, trasferte = true): Me =>
  ({ ...(ME as Me), role, payroll: { enabled: true, absences: false, trasferte } }) as Me;

const DAY = {
  date: '2026-11-02',
  awayMin: 720,
  abroadMin: 0,
  countries: ['IT'],
  overnight: true,
  continues: false,
  band: 'B6_12',
  amountCents: 2380,
  amountSource: 'CCNL',
  verify: false,
  regime: 'art. 51 c. 5 TUIR',
  mealProvided: false,
  lodgingProvided: false,
  mealAtBase: false,
  corrected: false,
  warnings: [],
};
const TRASFERTE = {
  driver: { id: 'd1', firstName: 'Mario', lastName: 'Rossi' },
  month: '2026-11',
  status: 'OPEN',
  closed: false,
  baseMissing: false,
  days: [
    DAY,
    {
      ...DAY,
      date: '2026-11-03',
      abroadMin: null,
      countries: ['FR', 'IT'],
      overnight: false,
      band: 'B12_18',
      amountCents: null,
      amountSource: null,
      verify: true,
      corrected: true,
      warnings: ['MIXED_COUNTRIES', 'INFO_NOT_ACKED'],
    },
  ],
  corrections: [
    {
      id: 'c1',
      date: '2026-11-03',
      awayMin: 900,
      abroadMin: null,
      overnight: null,
      excluded: false,
      mealProvided: true,
      lodgingProvided: false,
      mealAtBase: false,
      reason: 'Rientro tardi da Lione',
      createdAt: '2026-11-04T08:00:00.000Z',
    },
  ],
};
const PATH = 'GET /payroll/drivers/d1/months/2026-11/trasferte';

async function openMonth() {
  const user = await toNovember();
  await user.click(screen.getByRole('button', { name: /Rossi Mario/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Rossi Mario — novembre 2026' });
  return { user, dialog };
}

test('93: the month shows the proposal per day — hours, band, CCNL amount, rule label and signals', async () => {
  base({ [PATH]: () => ({ status: 200, json: TRASFERTE }) });
  renderPage(withTrasferte('MANAGER'));
  const { dialog } = await openMonth();
  const section = (await within(dialog).findByRole('heading', { name: 'Trasferte (proposta)' }))
    .parentElement as HTMLElement;
  expect(section).toHaveTextContent('mai dalle posizioni GPS');
  const first = await within(section).findByRole('row', { name: /lun 2/ });
  expect(first).toHaveTextContent('12:00');
  expect(first).toHaveTextContent('6–12 h');
  expect(first).toHaveTextContent('23,80');
  expect(first).toHaveTextContent('CCNL art. 62');
  expect(first).toHaveTextContent('art. 51 c. 5 TUIR');
  expect(first).toHaveTextContent('pernottamento');
  const mixed = within(section).getByRole('row', { name: /mar 3/ });
  expect(mixed).toHaveTextContent('da indicare');
  expect(mixed).toHaveTextContent('FR IT');
  expect(mixed).toHaveTextContent('Italia ed estero nello stesso giorno');
  expect(mixed).toHaveTextContent('da verificare');
  expect(mixed).toHaveTextContent('Informativa non ancora confermata dall’autista');
  expect(mixed).toHaveTextContent('rettificato');
  expect(within(section).getByText(/15:00 fuori sede · Pasto fornito/)).toBeInTheDocument();
  expect(within(section).getByText('Rientro tardi da Lione')).toBeInTheDocument();
});

test('93: the office corrects a day only with a reason; abroad over away is refused before sending', async () => {
  const { calls } = base({
    [PATH]: () => ({ status: 200, json: TRASFERTE }),
    'POST /payroll/trasferte/corrections': () => ({ status: 201, json: { id: 'c2' } }),
  });
  renderPage(withTrasferte('MANAGER'));
  const { user, dialog } = await openMonth();
  const section = (await within(dialog).findByRole('heading', { name: 'Trasferte (proposta)' }))
    .parentElement as HTMLElement;
  const add = within(section).getByRole('button', { name: 'Registra la rettifica' });
  expect(add).toBeDisabled();
  await user.selectOptions(within(section).getByLabelText('Giorno'), '2026-11-03');
  await user.type(within(section).getByLabelText(/^Ore fuori sede/), '14');
  await user.type(within(section).getByLabelText(/^Ore all’estero/), '15');
  expect(within(section).getByText('Al massimo le ore fuori sede')).toBeInTheDocument();
  await user.clear(within(section).getByLabelText(/^Ore all’estero/));
  await user.type(within(section).getByLabelText(/^Ore all’estero/), '9:30');
  await user.selectOptions(within(section).getByLabelText('Pernottamento fuori'), 'no');
  await user.click(within(section).getByRole('checkbox', { name: 'Pasto fornito' }));
  await user.type(within(section).getByRole('textbox', { name: 'Motivo' }), 'Ore da Lione');
  await user.click(add);
  await waitFor(() =>
    expect(calls.find((c) => c.key === 'POST /payroll/trasferte/corrections')?.body).toEqual({
      driverId: 'd1',
      date: '2026-11-03',
      awayMin: 840,
      abroadMin: 570,
      overnight: false,
      excluded: false,
      mealProvided: true,
      lodgingProvided: false,
      mealAtBase: false,
      reason: 'Ore da Lione',
    }),
  );
});

test('93: a correction is voided with a reason; a closed month has no form and no void', async () => {
  const { calls } = base({
    [PATH]: [
      () => ({ status: 200, json: TRASFERTE }),
      () => ({ status: 200, json: { ...TRASFERTE, closed: true, status: 'CLOSED' } }),
    ],
    'POST /payroll/trasferte/corrections/c1/void': () => ({ status: 200, json: { ok: true } }),
  });
  renderPage(withTrasferte('MANAGER'));
  const { user, dialog } = await openMonth();
  const section = (await within(dialog).findByRole('heading', { name: 'Trasferte (proposta)' }))
    .parentElement as HTMLElement;
  await user.click(await within(section).findByRole('button', { name: 'Annulla rettifica' }));
  const confirm = await screen.findByRole('dialog', { name: 'Annulla rettifica' });
  await user.type(within(confirm).getByRole('textbox', { name: 'Motivo' }), 'Doppione');
  await user.click(within(confirm).getByRole('button', { name: 'Annulla rettifica' }));
  await waitFor(() =>
    expect(
      calls.find((c) => c.key === 'POST /payroll/trasferte/corrections/c1/void')?.body,
    ).toEqual({ reason: 'Doppione' }),
  );
  await waitFor(() =>
    expect(within(section).queryByRole('button', { name: 'Registra la rettifica' })).toBeNull(),
  );
  expect(within(section).queryByRole('button', { name: 'Annulla rettifica' })).toBeNull();
});

test('93: without the base address the month says where to enter it', async () => {
  base({
    [PATH]: () => ({ status: 200, json: { ...TRASFERTE, baseMissing: true, days: [] } }),
  });
  renderPage(withTrasferte('MANAGER'));
  const { dialog } = await openMonth();
  expect(
    await within(dialog).findByText(/Impostazioni → Rientro in sede per calcolare/),
  ).toBeInTheDocument();
});

test('93: with trips off the month asks the server nothing about them', async () => {
  const { calls } = base();
  renderPage(withTrasferte('MANAGER', false));
  const { dialog } = await openMonth();
  await within(dialog).findByText('Più di 6 ore senza pausa');
  expect(within(dialog).queryByRole('heading', { name: 'Trasferte (proposta)' })).toBeNull();
  expect(calls.some((c) => c.key === PATH)).toBe(false);
});

test('93: a self-employed driver has no trips section', async () => {
  const { calls } = base({
    'GET /payroll/drivers/d1/months/2026-11': () => ({
      status: 200,
      json: { ...MONTH_D1, driver: { ...MONTH_D1.driver, employment: 'SELF_EMPLOYED' } },
    }),
  });
  renderPage(withTrasferte('MANAGER'));
  const { dialog } = await openMonth();
  await within(dialog).findByText('Più di 6 ore senza pausa');
  expect(calls.some((c) => c.key === PATH)).toBe(false);
});

test('93: the admin marks an employee as trasfertista; the flag is sent only with the module on', async () => {
  const { calls } = base({
    'PUT /payroll/drivers/d1': () => ({ status: 200, json: { ok: true } }),
  });
  renderPage(withTrasferte('ADMIN'));
  const user = await toNovember();
  const box = await screen.findByRole('checkbox', { name: 'Trasfertista — Rossi Mario' });
  expect(box).not.toBeChecked();
  await user.click(box);
  const row = box.closest('li') as HTMLElement;
  await user.click(within(row).getByRole('button', { name: 'Salva' }));
  await waitFor(() =>
    expect(calls.find((c) => c.key === 'PUT /payroll/drivers/d1')?.body).toEqual({
      payrollCode: DRIVERS.drivers[0]?.payrollCode,
      employment: 'EMPLOYEE',
      trasfertista: true,
      payrollG1: false,
    }),
  );
  // G1 (чл. 11 quinquies, ал. 7) — до трасфертиста, по указание на консултанта.
  const g1 = within(row).getByRole('checkbox', { name: 'Parametro G1 — Rossi Mario' });
  await user.click(g1);
  await user.click(within(row).getByRole('button', { name: 'Salva' }));
  await waitFor(() =>
    expect(calls.filter((c) => c.key === 'PUT /payroll/drivers/d1').at(-1)?.body).toMatchObject({
      payrollG1: true,
    }),
  );
  // Самонает — без отметка: етикетът е само за служителите.
  await user.selectOptions(within(row).getByRole('combobox'), 'SELF_EMPLOYED');
  expect(within(row).queryAllByRole('checkbox')).toHaveLength(0);
});
