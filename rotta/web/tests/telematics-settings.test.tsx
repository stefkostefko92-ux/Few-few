import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Integrations } from '@/pages/Integrations';
import { mockServer } from './helpers';
import { wrap } from './fuel-fixture';
import { ADMIN, OWNER } from './sdi-fixture';

/**
 * Vehicle telematics in Integrations (SPEC inv. 109): the owner turns the module on with the agreement
 * version, saves the provider credentials with password (they never come back), and removes them after a
 * confirmation; an admin reads the devices on demand and links each truck to its device.
 */
afterEach(() => vi.unstubAllGlobals());

const row = (module: string, enabled: boolean) => ({
  module,
  enabled,
  contractVersion: enabled ? '2026-12.6' : null,
  enabledAt: enabled ? '2026-12-06T09:00:00.000Z' : null,
});
const modules = (on: boolean) => ({
  contractVersion: '2026-12.6',
  modules: [row('API', false), row('TELEMATICS', on)],
});
const ACCOUNT = {
  provider: 'WEBFLEET',
  label: 'trasporti-esempio',
  username: 'rotta-api',
  setAt: '2026-12-05T08:00:00.000Z',
  lastPollAt: '2026-12-06T08:58:00.000Z',
  lastOkAt: '2026-12-06T08:58:00.000Z',
  lastError: null,
  pausedAt: null,
};
const TRUCKS = [
  { id: 'v1', plate: 'AB123CD', description: null, active: true, telematicsUnit: '0042' },
  { id: 'v2', plate: 'EF456GH', description: null, active: true, telematicsUnit: null },
  { id: 'v3', plate: 'ZZ999ZZ', description: null, active: false, telematicsUnit: null },
];
type State = { enabled: boolean; account: object | null };
const base = (on: boolean, s: State | State[]) => ({
  'GET /modules': () => ({ status: 200, json: modules(on) }),
  'GET /api-keys': () => ({ status: 200, json: { keys: [] } }),
  'GET /webhooks': () => ({ status: 200, json: { webhooks: [] } }),
  'GET /vehicles': () => ({ status: 200, json: { items: TRUCKS } }),
  'GET /telematics': Array.isArray(s)
    ? s.map((x) => () => ({ status: 200, json: x }))
    : () => ({ status: 200, json: s }),
});
const card = () => screen.findByRole('region', { name: 'Telematica del veicolo' });
const form = () => screen.getByRole('form', { name: 'Account del fornitore' });

test('109: the owner turns telematics on with the agreement version that describes it', async () => {
  const server = mockServer({
    ...base(false, { enabled: false, account: null }),
    'POST /modules/TELEMATICS/enable': () => ({ status: 200, json: { enabled: true } }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, OWNER);
  const tele = await card();
  expect(tele).toHaveTextContent('il fornitore non è un nostro subfornitore');
  expect(tele).toHaveTextContent('niente autista, velocità, carburante o chilometri');
  await user.click(within(tele).getByRole('checkbox'));
  await user.type(within(tele).getByLabelText('Password'), 'segreta-lunga');
  await user.click(within(tele).getByRole('button', { name: 'Attiva la telematica' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /modules/TELEMATICS/enable')?.body).toEqual({
      acceptContractVersion: '2026-12.6',
      password: 'segreta-lunga',
    }),
  );
});

test('109: an admin who is not the owner only sees that the module is off', async () => {
  mockServer(base(false, { enabled: false, account: null }));
  wrap(<Integrations />, ADMIN);
  const tele = await card();
  expect(await within(tele).findByText(/Può attivarlo solo il titolare/)).toBeVisible();
  expect(within(tele).queryByRole('button', { name: 'Attiva la telematica' })).toBeNull();
});

test('109: the owner saves Webfleet credentials; the provider password and the reauth stay apart', async () => {
  const server = mockServer({
    ...base(true, [
      { enabled: true, account: null },
      { enabled: true, account: ACCOUNT },
    ]),
    'PUT /telematics/account': () => ({ status: 200, json: { account: ACCOUNT } }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, OWNER);
  const tele = await card();
  expect(await within(tele).findByText('Nessun account collegato.')).toBeVisible();
  const secret = within(tele).getByLabelText("Password dell'utente API");
  expect(secret).toHaveAttribute('type', 'password');
  await user.type(within(tele).getByLabelText('Account'), 'trasporti-esempio');
  await user.type(within(tele).getByLabelText('Utente API'), 'rotta-api');
  await user.type(secret, 'Sup3r-Segreta');
  await user.type(within(tele).getByLabelText('Chiave API'), 'k-0000-1111');
  await user.type(within(form()).getByLabelText('Password'), 'la-mia-password');
  await user.click(within(tele).getByRole('button', { name: 'Verifica e salva' }));
  expect(await within(tele).findByText('Credenziali verificate e salvate.')).toBeVisible();
  expect(server.calls.find((c) => c.key === 'PUT /telematics/account')?.body).toEqual({
    provider: 'WEBFLEET',
    login: {
      account: 'trasporti-esempio',
      username: 'rotta-api',
      password: 'Sup3r-Segreta',
      apiKey: 'k-0000-1111',
    },
    password: 'la-mia-password',
  });
  expect(
    await within(tele).findByText(/Webfleet, account trasporti-esempio, utente rotta-api/),
  ).toBeVisible();
  expect(tele).not.toHaveTextContent('Sup3r-Segreta');
  expect(secret).toHaveValue('');
});

test('109: Geotab asks for the database, not the account and the key', async () => {
  const server = mockServer({
    ...base(true, { enabled: true, account: null }),
    'PUT /telematics/account': () => ({ status: 422, json: { error: 'TELEMATICS_AUTH_FAILED' } }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, OWNER);
  const tele = await card();
  await user.selectOptions(await within(tele).findByLabelText('Fornitore'), 'GEOTAB');
  expect(within(tele).queryByLabelText('Chiave API')).toBeNull();
  await user.type(within(tele).getByLabelText('Database'), 'trasporti_esempio');
  await user.type(within(tele).getByLabelText('Utente API'), 'rotta@trasporti.it');
  await user.type(within(tele).getByLabelText("Password dell'utente API"), 'Altra-Segreta');
  await user.type(within(form()).getByLabelText('Password'), 'la-mia-password');
  await user.click(within(tele).getByRole('button', { name: 'Verifica e salva' }));
  expect(await within(tele).findByText(/Il fornitore ha rifiutato le credenziali/)).toBeVisible();
  expect(server.calls.find((c) => c.key === 'PUT /telematics/account')?.body).toEqual({
    provider: 'GEOTAB',
    login: {
      database: 'trasporti_esempio',
      username: 'rotta@trasporti.it',
      password: 'Altra-Segreta',
    },
    password: 'la-mia-password',
  });
});

test('109: a paused account says why; an admin cannot save credentials', async () => {
  mockServer(
    base(true, {
      enabled: true,
      account: { ...ACCOUNT, lastError: 'AUTH_FAILED', pausedAt: '2026-12-06T09:00:00.000Z' },
    }),
  );
  wrap(<Integrations />, ADMIN);
  const tele = await card();
  expect(await within(tele).findByText(/Lettura sospesa/)).toBeVisible();
  expect(within(tele).getByText('Le credenziali le salva solo il titolare.')).toBeVisible();
  expect(within(tele).queryByLabelText("Password dell'utente API")).toBeNull();
  expect(within(tele).queryByRole('button', { name: 'Rimuovi le credenziali' })).toBeNull();
});

test('109: removing the credentials asks first and needs no password', async () => {
  const server = mockServer({
    ...base(true, [
      { enabled: true, account: ACCOUNT },
      { enabled: true, account: null },
    ]),
    'DELETE /telematics/account': () => ({ status: 200, json: { ok: true } }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, OWNER);
  const tele = await card();
  await user.click(await within(tele).findByRole('button', { name: 'Rimuovi le credenziali' }));
  const dialog = await screen.findByRole('dialog', {
    name: 'Rimuovere le credenziali del fornitore?',
  });
  expect(dialog).toHaveTextContent('Rotta smette subito di leggere dal camion');
  await user.click(within(dialog).getByRole('button', { name: 'Rimuovi le credenziali' }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'DELETE /telematics/account')).toBe(true),
  );
  expect(await within(tele).findByText('Nessun account collegato.')).toBeVisible();
});

test('109: an admin reads the devices on demand and links a truck; a taken device is named', async () => {
  const server = mockServer({
    ...base(true, { enabled: true, account: ACCOUNT }),
    'GET /telematics/units': () => ({
      status: 200,
      json: {
        units: [
          { unit: '0042', name: 'Camion 1', number: '0042', plate: 'AB123CD' },
          { unit: '0043', name: 'Camion 2', number: '0043', plate: 'EF456GH' },
        ],
      },
    }),
    'PUT /vehicles/v2/telematics': [
      () => ({ status: 409, json: { error: 'TELEMATICS_UNIT_TAKEN' } }),
      () => ({
        status: 200,
        json: { vehicle: { id: 'v2', plate: 'EF456GH', telematicsUnit: '0043' } },
      }),
    ],
  });
  const user = userEvent.setup();
  wrap(<Integrations />, ADMIN);
  const tele = await card();
  expect(await within(tele).findByText('Collegato a 0042')).toBeVisible();
  expect(within(tele).queryByText(/ZZ999ZZ/)).toBeNull();
  expect(server.calls.some((c) => c.key === 'GET /telematics/units')).toBe(false);
  await user.click(within(tele).getByRole('button', { name: 'Leggi i dispositivi' }));
  const pick = await within(tele).findByLabelText('Dispositivo di EF456GH');
  await user.selectOptions(pick, '0042');
  expect(await within(tele).findByText(/già collegato a un altro camion/)).toBeVisible();
  await user.selectOptions(pick, '0043');
  expect(await within(tele).findByText('Collegamento salvato.')).toBeVisible();
  expect(server.calls.filter((c) => c.key === 'PUT /vehicles/v2/telematics').at(-1)?.body).toEqual({
    unit: '0043',
  });
});

test('109: unlinking sends null; a busy provider is explained', async () => {
  const server = mockServer({
    ...base(true, { enabled: true, account: ACCOUNT }),
    'GET /telematics/units': [
      () => ({ status: 429, json: { error: 'TELEMATICS_BUSY' } }),
      () => ({
        status: 200,
        json: { units: [{ unit: '0042', name: 'Camion 1', number: null, plate: null }] },
      }),
    ],
    'PUT /vehicles/v1/telematics': () => ({
      status: 200,
      json: { vehicle: { id: 'v1', plate: 'AB123CD', telematicsUnit: null } },
    }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, ADMIN);
  const tele = await card();
  await user.click(await within(tele).findByRole('button', { name: 'Leggi i dispositivi' }));
  expect(await within(tele).findByText(/Il fornitore limita le letture/)).toBeVisible();
  await user.click(within(tele).getByRole('button', { name: 'Leggi i dispositivi' }));
  const pick = await within(tele).findByLabelText('Dispositivo di AB123CD');
  expect(pick).toHaveValue('0042');
  await user.selectOptions(pick, '');
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'PUT /vehicles/v1/telematics')?.body).toEqual({
      unit: null,
    }),
  );
});
