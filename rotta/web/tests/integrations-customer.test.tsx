import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Integrations } from '@/pages/Integrations';
import { mockServer } from './helpers';
import { wrap } from './fuel-fixture';
import { ADMIN, base, hook, key } from './integrations-fixture';

/**
 * A key or a webhook for one customer (SPEC inv. 104–105): the customer is chosen only when it is created and the
 * list says whose it is; by default it is for the whole company.
 */
afterEach(() => vi.unstubAllGlobals());

const customer = (id: string, name: string) => ({
  id,
  name,
  vatNumber: null,
  email: null,
  phone: null,
  address: null,
  podEmail: false,
});
const customers = {
  'GET /customers': () => ({
    status: 200,
    json: {
      customers: [
        customer('11111111-1111-4111-8111-111111111111', 'Mio Cliente Srl'),
        customer('22222222-2222-4222-8222-222222222222', 'Altro Cliente Srl'),
      ],
    },
  }),
};
const only = { id: '11111111-1111-4111-8111-111111111111', name: 'Mio Cliente Srl' };

test('the list names the customer of a restricted key and webhook', async () => {
  mockServer({
    ...base(true, [key({ customer: only })], [hook({ customer: only })]),
    ...customers,
  });
  wrap(<Integrations />, ADMIN);
  await vi.waitFor(() => expect(screen.getAllByText('Solo Mio Cliente Srl')).toHaveLength(2));
});

test('a new key for one customer sends its id; “all customers” sends none', async () => {
  const token = `rotta_${'a'.repeat(32)}.${'b'.repeat(43)}`;
  const server = mockServer({
    ...base(true),
    ...customers,
    'POST /api-keys': () => ({ status: 201, json: { key: key({ customer: only }), token } }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, ADMIN);
  await user.click(await screen.findByRole('button', { name: 'Nuova chiave' }));
  const dialog = await screen.findByRole('dialog', { name: 'Nuova chiave' });
  const select = within(dialog).getByLabelText('Cliente');
  expect(select).toHaveValue('');
  expect(
    within(dialog).getByRole('option', { name: 'Tutti i clienti (un sistema della tua azienda)' }),
  ).toBeVisible();
  await within(dialog).findByRole('option', { name: 'Mio Cliente Srl' });
  await user.selectOptions(select, 'Mio Cliente Srl');
  await user.type(within(dialog).getByLabelText('Nome'), 'Portale Mio Cliente');
  await user.type(within(dialog).getByLabelText('Password'), 'segreta-lunga');
  await user.click(within(dialog).getByRole('button', { name: 'Crea chiave' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /api-keys')?.body).toEqual({
      name: 'Portale Mio Cliente',
      scopes: ['trips:read'],
      customerId: only.id,
      password: 'segreta-lunga',
    }),
  );
});

test('a new webhook for one customer sends its id', async () => {
  const server = mockServer({
    ...base(true, [], [hook({ customer: only })]),
    ...customers,
    'POST /webhooks': () => ({
      status: 201,
      json: { webhook: hook({ id: 'w2', customer: only }), secret: `whsec_${'c'.repeat(43)}` },
    }),
  });
  const user = userEvent.setup();
  wrap(<Integrations />, ADMIN);
  await user.click(await screen.findByRole('button', { name: 'Nuovo indirizzo' }));
  const dialog = await screen.findByRole('dialog', { name: 'Nuovo indirizzo' });
  await within(dialog).findByRole('option', { name: 'Mio Cliente Srl' });
  await user.selectOptions(within(dialog).getByLabelText('Cliente'), 'Mio Cliente Srl');
  await user.type(within(dialog).getByLabelText(/Indirizzo/), 'https://erp.mio.example/h');
  await user.type(within(dialog).getByLabelText('Password'), 'segreta-lunga');
  await user.click(within(dialog).getByRole('button', { name: 'Aggiungi indirizzo' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /webhooks')?.body).toMatchObject({
      url: 'https://erp.mio.example/h',
      customerId: only.id,
    }),
  );
});
