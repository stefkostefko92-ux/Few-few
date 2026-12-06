import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Integrations } from '@/pages/Integrations';
import { mockServer } from './helpers';
import { wrap } from './fuel-fixture';
import { ADMIN, LIVE, OWNER, sdiModules, state } from './sdi-fixture';

/**
 * SdI in Integrations (SPEC inv. 106): the owner turns it on with the agreement version, an admin saves the
 * Invoicetronic key with password (the key never comes back), removes it after a confirmation, and moves the
 * file numbering forward.
 */
afterEach(() => vi.unstubAllGlobals());

const base = (sdi: boolean, s: object | object[] = state()) => ({
  'GET /modules': () => ({ status: 200, json: sdiModules(sdi) }),
  'GET /api-keys': () => ({ status: 200, json: { keys: [] } }),
  'GET /webhooks': () => ({ status: 200, json: { webhooks: [] } }),
  'GET /sdi': Array.isArray(s)
    ? s.map((x) => () => ({ status: 200, json: x }))
    : () => ({ status: 200, json: s }),
});
const card = () => screen.findByRole('region', { name: 'Fatture elettroniche SdI' });

test('the owner turns SdI on with the agreement version that describes it, password and code', async () => {
  const server = mockServer({
    ...base(false, { enabled: false, account: null }),
    'POST /modules/SDI/enable': () => ({ status: 200, json: { enabled: true } }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, OWNER);
  const sdi = await card();
  expect(sdi).toHaveTextContent('Rotta non è un canale accreditato allo SdI');
  expect(sdi).toHaveTextContent('i dati dell’elenco restano 24 mesi');
  await user.click(within(sdi).getByRole('checkbox'));
  await user.type(within(sdi).getByLabelText('Password'), 'segreta-lunga');
  await user.click(within(sdi).getByRole('button', { name: 'Attiva le fatture elettroniche SdI' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /modules/SDI/enable')?.body).toEqual({
      acceptContractVersion: '2026-12.6',
      password: 'segreta-lunga',
    }),
  );
});

test('an admin saves the key with the password; only the environment and the last 4 come back', async () => {
  const testKey = { mode: 'TEST', last4: 'aaaa', setAt: '2026-12-06T09:00:00.000Z' };
  const server = mockServer({
    ...base(true, [state(null), state(testKey)]),
    'PUT /sdi/key': () => ({ status: 200, json: { account: testKey } }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, ADMIN);
  const sdi = await card();
  expect(await within(sdi).findByText(/Nessuna chiave/)).toBeVisible();
  const field = within(sdi).getByLabelText('Chiave API (ik_live_… o ik_test_…)');
  expect(field).toHaveAttribute('type', 'password');
  await user.type(field, `ik_test_${'a'.repeat(32)}`);
  await user.type(within(sdi).getByLabelText('Password'), 'segreta-lunga');
  await user.click(within(sdi).getByRole('button', { name: 'Verifica e salva la chiave' }));
  expect(await within(sdi).findByText('Chiave verificata e salvata.')).toBeVisible();
  expect(server.calls.find((c) => c.key === 'PUT /sdi/key')?.body).toEqual({
    key: `ik_test_${'a'.repeat(32)}`,
    password: 'segreta-lunga',
  });
  expect(await within(sdi).findByText(/Chiave di prova che finisce con …aaaa/)).toBeVisible();
  expect(within(sdi).getByText(/le fatture non arrivano allo SdI vero/)).toBeVisible();
  expect(field).toHaveValue('');
  expect(sdi).toHaveTextContent('Rotta non registra e non cambia questo indirizzo');
});

test('a malformed key is refused before any request; a key Invoicetronic does not know is named', async () => {
  const server = mockServer({
    ...base(true, state(null)),
    'PUT /sdi/key': () => ({ status: 422, json: { error: 'SDI_KEY_INVALID' } }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, ADMIN);
  const sdi = await card();
  const field = await within(sdi).findByLabelText('Chiave API (ik_live_… o ik_test_…)');
  await user.type(field, 'sk_live_qualcosa');
  await user.type(within(sdi).getByLabelText('Password'), 'segreta-lunga');
  await user.click(within(sdi).getByRole('button', { name: 'Verifica e salva la chiave' }));
  expect(await within(sdi).findByText(/La chiave inizia con ik_live_ o ik_test_/)).toBeVisible();
  expect(server.calls.some((c) => c.key === 'PUT /sdi/key')).toBe(false);
  await user.clear(field);
  await user.type(field, `ik_live_${'b'.repeat(32)}`);
  await user.click(within(sdi).getByRole('button', { name: 'Verifica e salva la chiave' }));
  expect(await within(sdi).findByText('Invoicetronic non riconosce la chiave.')).toBeVisible();
});

test('removing the key asks first and needs no password', async () => {
  const server = mockServer({
    ...base(true, [state(LIVE), state(null)]),
    'DELETE /sdi/key': () => ({ status: 200, json: { account: null } }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, ADMIN);
  const sdi = await card();
  expect(await within(sdi).findByText(/Chiave di produzione che finisce con …abcd/)).toBeVisible();
  await user.click(within(sdi).getByRole('button', { name: 'Rimuovi la chiave' }));
  const dialog = await screen.findByRole('dialog', { name: 'Rimuovere la chiave?' });
  expect(dialog).toHaveTextContent('Le fatture in coda non partono più');
  await user.click(within(dialog).getByRole('button', { name: 'Rimuovi la chiave' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'DELETE /sdi/key')?.body).toBeUndefined(),
  );
  expect(await within(sdi).findByText(/Nessuna chiave/)).toBeVisible();
});

test('the numbering only moves forward: the next number is shown, going back is explained', async () => {
  const server = mockServer({
    ...base(true, state(LIVE, '00002')),
    'PUT /sdi/sequence': [
      () => ({ status: 409, json: { error: 'SEQ_BACKWARDS' } }),
      () => ({ status: 200, json: { nextProgressivo: '0000A' } }),
    ],
  });
  const user = userEvent.setup();
  wrap(<Integrations />, ADMIN);
  const sdi = await card();
  expect(await within(sdi).findByText('Il prossimo file avrà il progressivo 00002.')).toBeVisible();
  const field = within(sdi).getByLabelText(
    'Ultimo progressivo usato altrove (fino a 5 caratteri, 0–9 e A–Z)',
  );
  await user.type(field, '1');
  await user.click(within(sdi).getByRole('button', { name: 'Aggiorna la numerazione' }));
  expect(await within(sdi).findByText(/La numerazione va solo avanti/)).toBeVisible();
  await user.clear(field);
  await user.type(field, '9');
  await user.click(within(sdi).getByRole('button', { name: 'Aggiorna la numerazione' }));
  expect(
    await within(sdi).findByText('Numerazione aggiornata: il prossimo progressivo è 0000A.'),
  ).toBeVisible();
  expect(server.calls.filter((c) => c.key === 'PUT /sdi/sequence').at(-1)?.body).toEqual({
    lastUsed: '9',
  });
});
