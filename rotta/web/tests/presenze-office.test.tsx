import { expect, test } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '@/api/schemas';
import { ME, mockServer } from './helpers';
import { MONTH_D1, base, on, renderPage, toNovember, useFrozenClock } from './presenze-fixture';

/**
 * Presenze (SPEC инв. 91): часовете при други работодатели, поправката на отметка с причина, консултантът само за
 * четене и изключеният модул. Менюто, решетката и затварянето са в `presenze.test.tsx`.
 */

useFrozenClock();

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
