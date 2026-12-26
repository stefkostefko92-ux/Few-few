import { afterEach, expect, test, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PayrollSettings } from '@/settings/Payroll';
import { configOf, draftOf } from '@/settings/payrollDraft';
import { dayMinOf } from '@/payroll/trasfertaFormat';
import type { PayrollConfig } from '@/api/payroll';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';
import { BASE, CONFIG, wrap } from './payroll-settings-fixture';

/**
 * Impostazioni → Paghe → Trasferte (SPEC инв. 93): отделно включване от OWNER при включен Presenze и попълнено
 * седалище; ADMIN задава кодовете по лента и ставките на фирмата в центове.
 */

afterEach(() => vi.unstubAllGlobals());

const ON = { ...CONFIG, enabled: true, acceptedContractVersion: '2026-12.5' };
const TRF_ON = { ...ON, trasferte: { enabled: true, contractVersion: '2026-12.5' } };

test('93: the owner turns trips on with the agreement; without the base address the server says where', async () => {
  const { calls } = mockServer({
    'GET /payroll/config': () => ({ status: 200, json: ON }),
    'POST /payroll/trasferte/enable': [
      () => ({ status: 422, json: { error: 'DEPOT_MISSING' } }),
      () => ({ status: 200, json: { enabled: true, contractVersion: '2026-12.5' } }),
    ],
  });
  const user = userEvent.setup();
  renderWithQuery(wrap({ ...(ME as Me), role: 'OWNER' }, <PayrollSettings />));
  const section = (await screen.findByRole('heading', { name: 'Trasferte' }))
    .parentElement as HTMLElement;
  expect(section).toHaveTextContent('mai dalle posizioni GPS');
  expect(section).toHaveTextContent('senza calcolo fiscale');
  await user.click(within(section).getByRole('checkbox'));
  await user.type(within(section).getByLabelText('Password'), 'segreta-lunga');
  await user.click(within(section).getByRole('button', { name: 'Attiva le trasferte' }));
  expect(
    await within(section).findByText(/inseriscilo in Impostazioni → Rientro in sede, poi attiva/),
  ).toBeInTheDocument();
  // Dopo l’errore password e accettazione restano: basta riprovare.
  await user.click(within(section).getByRole('button', { name: 'Attiva le trasferte' }));
  await waitFor(() =>
    expect(calls.filter((c) => c.key === 'POST /payroll/trasferte/enable')[1]?.body).toEqual({
      acceptContractVersion: '2026-12.5',
      password: 'segreta-lunga',
    }),
  );
});

test('93: with Presenze off there is no trips switch; with trips off the form sends no rates', async () => {
  mockServer({ 'GET /payroll/config': () => ({ status: 200, json: CONFIG }) });
  const { unmount } = renderWithQuery(wrap({ ...(ME as Me), role: 'OWNER' }, <PayrollSettings />));
  await screen.findByRole('button', { name: 'Attiva Presenze' });
  expect(screen.queryByRole('heading', { name: 'Trasferte' })).toBeNull();
  unmount();
  vi.unstubAllGlobals();

  const { calls } = mockServer({
    'GET /payroll/config': () => ({ status: 200, json: ON }),
    'PUT /payroll/config': (body) => ({ status: 200, json: { config: body, enabled: true } }),
  });
  const user = userEvent.setup();
  renderWithQuery(wrap({ ...(ME as Me), role: 'ADMIN' }, <PayrollSettings />));
  await user.click(await screen.findByRole('button', { name: 'Salva le impostazioni' }));
  expect(screen.queryByText('Codici delle trasferte')).toBeNull();
  await waitFor(() =>
    expect(calls.find((c) => c.key === 'PUT /payroll/config')?.body).toEqual(BASE),
  );
});

test('93: the admin sets the codes per band and the company rates in cents; a bad rate blocks saving', async () => {
  const { calls } = mockServer({
    'GET /payroll/config': () => ({ status: 200, json: TRF_ON }),
    'PUT /payroll/config': (body) => ({ status: 200, json: { config: body, enabled: true } }),
  });
  const user = userEvent.setup();
  renderWithQuery(wrap({ ...(ME as Me), role: 'ADMIN' }, <PayrollSettings />));
  const legend = await screen.findByText('Codici delle trasferte');
  const fields = legend.parentElement as HTMLElement;
  expect(fields).toHaveTextContent('Italia 23,80 · 35,02 · 43,16 €');
  const code = within(fields).getByRole('textbox', { name: 'Estero 12–18 h' });
  await user.clear(code);
  await user.type(code, 'TE2');
  await user.click(within(fields).getByRole('checkbox', { name: 'Tariffe dell’azienda' }));
  const save = screen.getByRole('button', { name: 'Salva le impostazioni' });
  expect(save).toBeDisabled();
  const rates = ['25', '36,5', '45', '33', '46', '64,00'];
  const labels = [
    'Italia 6–12 h (€)',
    'Italia 12–18 h (€)',
    'Italia 18–24 h (€)',
    'Estero 6–12 h (€)',
    'Estero 12–18 h (€)',
    'Estero 18–24 h (€)',
  ];
  for (const [i, label] of labels.entries()) {
    await user.type(within(fields).getByRole('textbox', { name: label }), rates[i] ?? '');
  }
  await user.type(within(fields).getByRole('textbox', { name: 'Italia 6–12 h (€)' }), ',999');
  expect(save).toBeDisabled();
  await user.clear(within(fields).getByRole('textbox', { name: 'Italia 6–12 h (€)' }));
  await user.type(within(fields).getByRole('textbox', { name: 'Italia 6–12 h (€)' }), '25');
  await user.click(save);
  await waitFor(() =>
    expect(calls.find((c) => c.key === 'PUT /payroll/config')?.body).toEqual({
      ...BASE,
      codes: { ...BASE.codes, TRF_EST_2: 'TE2' },
      trasfertaRates: { it: [2500, 3650, 4500], abroad: [3300, 4600, 6400] },
    }),
  );
});

test('93: the draft keeps the rates in euro and turning them off sends null', () => {
  const cfg = {
    ...BASE,
    trasfertaRates: { it: [2500, 3650, 4500], abroad: [3300, 4600, 6400] },
  } as PayrollConfig;
  const d = draftOf(cfg);
  expect(d.rates.it).toEqual(['25,00', '36,50', '45,00']);
  expect(configOf(d, true)?.trasfertaRates).toEqual(cfg.trasfertaRates);
  expect(configOf({ ...d, ratesOn: false }, true)?.trasfertaRates).toBeNull();
  expect(configOf(d, false)).not.toHaveProperty('trasfertaRates');
  expect(configOf({ ...d, rates: { ...d.rates, abroad: ['1001', '1', '1'] } }, true)).toBeNull();
});

test('93: the hours of a correction — “12” or “12:30”, up to 25 h; empty keeps the computed value', () => {
  expect(dayMinOf('')).toBeNull();
  expect(dayMinOf('12')).toBe(720);
  expect(dayMinOf('12:30')).toBe(750);
  expect(dayMinOf('25')).toBe(1500);
  expect(dayMinOf('25:01')).toBeNaN();
  expect(dayMinOf('7:75')).toBeNaN();
  expect(dayMinOf('abc')).toBeNaN();
});
