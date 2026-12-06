import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Integrations } from '@/pages/Integrations';
import { mockServer } from './helpers';
import { wrap } from './fuel-fixture';
import { ADMIN, OWNER, base, hook, key } from './integrations-fixture';

/**
 * Integrations (SPEC inv. 104–105): the module card, keys with the token shown once, revoking, webhooks with the
 * signing secret shown once, the address change that asks for the password, the deliveries and their retry.
 */
afterEach(() => vi.unstubAllGlobals());

test('module off: an admin reads that the owner turns it on; old keys can still be revoked, nothing new', async () => {
  const server = mockServer({
    ...base(false, [key()], [hook()]),
    'POST /api-keys/k1/revoke': () => ({ status: 200, json: { key: key({ revokedAt: 'x' }) } }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, ADMIN);
  expect(
    await screen.findByText('API e webhook non sono attivi. Li attiva il titolare.'),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Nuova chiave' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Nuovo indirizzo' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Invia prova' })).toBeNull();
  expect(await screen.findByRole('button', { name: 'Elimina' })).toBeVisible();
  await user.click(await screen.findByRole('button', { name: 'Revoca' }));
  const confirm = await screen.findByRole('dialog', { name: 'Revocare la chiave?' });
  expect(within(confirm).getByText(/«Gestionale magazzino» smette subito/)).toBeVisible();
  await user.click(within(confirm).getByRole('button', { name: 'Revoca' }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'POST /api-keys/k1/revoke')).toBe(true),
  );
});

test('the owner turns it on with the agreement version that describes it, password and code', async () => {
  const server = mockServer({
    ...base(false),
    'POST /modules/API/enable': () => ({ status: 200, json: { enabled: true } }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, OWNER);
  const intro = await screen.findByText(
    /nome e indirizzo del destinatario, esito, ora della consegna, importi in contrassegno/,
  );
  expect(intro).toBeVisible();
  expect(intro).toHaveTextContent(/da cui si può risalire all’autista/);
  expect(intro).toHaveTextContent(/Una chiave limitata a un cliente vede solo/);
  expect(intro).toHaveTextContent(/fuori dallo Spazio economico europeo/);
  await user.click(screen.getByRole('checkbox'));
  await user.type(screen.getByLabelText('Password'), 'segreta-lunga');
  await user.click(screen.getByRole('button', { name: 'Attiva API e webhook' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /modules/API/enable')?.body).toEqual({
      acceptContractVersion: '2026-12.6',
      password: 'segreta-lunga',
    }),
  );
});

test('working keys come first, expired next, revoked last', async () => {
  mockServer(
    base(true, [
      key({ id: 'k3', name: 'Vecchio ERP', revokedAt: '2026-12-02T08:00:00.000Z' }),
      key({ id: 'k2', name: 'Scaduta', expiresAt: '2026-12-01T00:00:00.000Z' }),
      key({ id: 'k1', name: 'Magazzino' }),
    ]),
  );
  wrap(<Integrations />, ADMIN);
  await screen.findByText('Magazzino');
  const names = screen
    .getAllByRole('listitem')
    .map((li) => li.textContent ?? '')
    .filter((x) => /Magazzino|Scaduta|Vecchio ERP/.test(x));
  expect(names.map((x) => x.split(' ')[0])).toEqual(['Magazzino', 'Scaduta', 'Vecchio']);
});

test('a new key: name, scopes, password; the token is shown once and is gone after closing', async () => {
  const token = `rotta_${'a'.repeat(32)}.${'b'.repeat(43)}`;
  const server = mockServer({
    ...base(true),
    'POST /api-keys': [
      () => ({ status: 401, json: { error: 'REAUTH_FAILED' } }),
      () => ({ status: 201, json: { key: key(), token } }),
    ],
  });
  const user = userEvent.setup();
  const { client } = wrap(<Integrations />, ADMIN);
  await user.click(await screen.findByRole('button', { name: 'Nuova chiave' }));
  const dialog = await screen.findByRole('dialog', { name: 'Nuova chiave' });
  await user.type(within(dialog).getByLabelText('Nome'), 'Gestionale magazzino');
  await user.click(within(dialog).getByLabelText('Scaricare il POD delle consegne concluse'));
  await user.type(within(dialog).getByLabelText('Password'), 'sbagliata');
  await user.click(within(dialog).getByRole('button', { name: 'Crea chiave' }));
  expect(await within(dialog).findByText('Password o codice dell’app non corretti.')).toBeVisible();
  await user.click(within(dialog).getByRole('button', { name: 'Crea chiave' }));
  const shown = await screen.findByRole('dialog', { name: 'La nuova chiave' });
  expect(within(shown).getByTestId('secret-once')).toHaveTextContent(token);
  expect(server.calls.filter((c) => c.key === 'POST /api-keys').at(-1)?.body).toEqual({
    name: 'Gestionale magazzino',
    scopes: ['trips:read', 'pod:read'],
    password: 'sbagliata',
  });
  await user.click(within(shown).getByRole('button', { name: 'Fatto' }));
  await vi.waitFor(() => expect(screen.queryByTestId('secret-once')).toBeNull());
  // Neither the token nor the password stays in the mutation cache.
  await vi.waitFor(() => {
    const cached = JSON.stringify(
      client
        .getMutationCache()
        .getAll()
        .map((m) => [m.state.data, m.state.variables]),
    );
    expect(cached).not.toContain(token);
    expect(cached).not.toContain('sbagliata');
  });
});

test('a webhook: the secret once; changing only events needs no password, a new address does', async () => {
  const secret = `whsec_${'c'.repeat(43)}`;
  const server = mockServer({
    ...base(true, [], [hook()]),
    'POST /webhooks': () => ({ status: 201, json: { webhook: hook({ id: 'w2' }), secret } }),
    'PATCH /webhooks/w1': () => ({ status: 200, json: { webhook: hook() } }),
  });
  const user = userEvent.setup();
  const { client } = wrap(<Integrations />, ADMIN);
  await user.click(await screen.findByRole('button', { name: 'Nuovo indirizzo' }));
  const add = await screen.findByRole('dialog', { name: 'Nuovo indirizzo' });
  await user.type(within(add).getByLabelText('Indirizzo (https)'), 'https://wms.example.com/h');
  await user.type(within(add).getByLabelText('Password'), 'segreta-lunga');
  await user.click(within(add).getByRole('button', { name: 'Aggiungi indirizzo' }));
  const shown = await screen.findByRole('dialog', { name: 'Il segreto di firma' });
  expect(within(shown).getByTestId('secret-once')).toHaveTextContent(secret);
  expect(server.calls.find((c) => c.key === 'POST /webhooks')?.body).toEqual({
    url: 'https://wms.example.com/h',
    events: ['trip.created', 'trip.status_changed', 'stop.status_changed', 'stop.delayed'],
    password: 'segreta-lunga',
  });
  await user.click(within(shown).getByRole('button', { name: 'Fatto' }));
  await vi.waitFor(() =>
    expect(
      JSON.stringify(
        client
          .getMutationCache()
          .getAll()
          .map((m) => [m.state.data, m.state.variables]),
      ),
    ).not.toMatch(/whsec_|segreta-lunga/),
  );

  await user.click(screen.getByRole('button', { name: 'Modifica' }));
  const edit = await screen.findByRole('dialog', { name: 'Modifica indirizzo' });
  expect(within(edit).queryByLabelText('Password')).toBeNull();
  await user.click(within(edit).getByLabelText(/^Stato del viaggio/));
  await user.click(within(edit).getByRole('button', { name: 'Salva' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'PATCH /webhooks/w1')?.body).toEqual({
      events: ['trip.created', 'trip.status_changed', 'stop.delayed'],
    }),
  );

  await user.click(screen.getByRole('button', { name: 'Modifica' }));
  const move = await screen.findByRole('dialog', { name: 'Modifica indirizzo' });
  const url = within(move).getByLabelText('Indirizzo (https)');
  await user.clear(url);
  await user.type(url, 'https://altro.example.com/h');
  expect(within(move).getByText(/manda i dati altrove/)).toBeVisible();
  expect(within(move).getByRole('button', { name: 'Salva' })).toBeDisabled();
});

test('a paused address shows why; the delete confirmation names only the host, not the query', async () => {
  mockServer(base(true, [], [hook({ active: false, disabledReason: 'FAILURES' })]));
  const user = userEvent.setup();
  wrap(<Integrations />, ADMIN);
  expect(await screen.findByText('Sospeso dopo 5 invii falliti di seguito')).toBeVisible();
  // The list never shows the query, where receivers often keep their own token.
  expect(screen.getByText('https://erp.example.com/rotta?…')).toBeVisible();
  expect(screen.queryByText(/q-segreto/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Invia prova' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Elimina' }));
  const confirm = await screen.findByRole('dialog', { name: 'Eliminare l’indirizzo?' });
  expect(within(confirm).getByText(/^erp\.example\.com non riceverà/)).toBeVisible();
  expect(within(confirm).queryByText(/q-segreto/)).toBeNull();
});

test('deliveries: outcome and error kind only; a failed one is retried', async () => {
  const server = mockServer({
    ...base(true, [], [hook()]),
    'GET /webhooks/w1/deliveries': () => ({
      status: 200,
      json: {
        deliveries: [
          {
            id: 'd1',
            eventId: 'e1',
            eventType: 'stop.delayed',
            status: 'FAILED',
            attempts: 7,
            nextAttemptAt: '2026-12-02T10:00:00.000Z',
            lastStatus: 500,
            lastError: 'HTTP_500',
            deliveredAt: null,
            createdAt: '2026-12-01T08:00:00.000Z',
          },
          {
            id: 'd2',
            eventId: 'e2',
            eventType: 'trip.created',
            status: 'DELIVERED',
            attempts: 1,
            nextAttemptAt: '2026-12-01T07:00:00.000Z',
            lastStatus: 200,
            lastError: null,
            deliveredAt: '2026-12-01T07:00:01.000Z',
            createdAt: '2026-12-01T07:00:00.000Z',
          },
        ],
      },
    }),
    'POST /webhooks/w1/deliveries/d1/retry': () => ({ status: 200, json: { delivery: {} } }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, ADMIN);
  await user.click(await screen.findByRole('button', { name: 'Invii' }));
  const dialog = await screen.findByRole('dialog', { name: 'Invii a erp.example.com' });
  expect(await within(dialog).findByText(/7 tentativi · risposta HTTP 500/)).toBeVisible();
  expect(within(dialog).getByText('Fallito')).toBeVisible();
  expect(within(dialog).getByText('Consegnato')).toBeVisible();
  // Only the failed one offers a retry: a delivered event is not sent twice by mistake.
  expect(within(dialog).getAllByRole('button', { name: 'Riprova' })).toHaveLength(1);
  await user.click(within(dialog).getByRole('button', { name: 'Riprova' }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'POST /webhooks/w1/deliveries/d1/retry')).toBe(true),
  );
});
