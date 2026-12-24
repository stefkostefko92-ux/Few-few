import { afterEach, expect, test, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import type { Me } from '@/api/schemas';
import { I18nProvider } from '@/i18n/I18n';
import { Members } from '@/settings/Members';
import { InvitationsBanner } from '@/app/InvitationsBanner';
import { ME, mockServer, renderWithQuery } from './helpers';

/**
 * Членство само със съгласие (SPEC инв. 97): паролата е задължителна, висящите покани се виждат и се
 * отменят, а поканеният ги приема или отказва от лентата горе.
 */

afterEach(() => vi.unstubAllGlobals());

const wrap = (me: Me, ui: React.ReactNode) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>{ui}</SessionProvider>
    </I18nProvider>,
  );

const LIST = {
  members: [
    {
      id: 'm1',
      role: 'ADMIN',
      user: { id: 'u1', name: 'Giulia Bianchi', email: 'g@x.it', active: true },
    },
  ],
  invites: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Paolo Neri',
      email: 'p@x.it',
      role: 'DISPATCHER',
      createdAt: '2026-12-05T10:00:00.000Z',
      expiresAt: '2026-12-19T10:00:00.000Z',
    },
  ],
};

test('the initial password is required and the answer does not say whether the account existed', async () => {
  const { calls } = mockServer({
    'GET /members': () => ({ status: 200, json: LIST }),
    'POST /members': () => ({ status: 201, json: { id: 'x' } }),
  });
  const user = userEvent.setup();
  wrap({ ...(ME as Me), role: 'ADMIN' }, <Members />);
  await user.click(await screen.findByRole('button', { name: 'Aggiungi persona' }));
  const password = screen.getByLabelText(/Password iniziale/);
  expect(password).toBeRequired();
  await user.type(screen.getByLabelText('Nome e cognome'), 'Anna Rossi');
  await user.type(screen.getByLabelText('Email'), 'anna@x.it');
  await user.type(password, 'Password-lunga-2026');
  await user.click(screen.getAllByRole('button', { name: 'Aggiungi persona' }).at(-1)!);
  await waitFor(() => expect(calls.some((c) => c.key === 'POST /members')).toBe(true));
  expect(calls.find((c) => c.key === 'POST /members')?.body).toEqual({
    email: 'anna@x.it',
    name: 'Anna Rossi',
    role: 'DISPATCHER',
    password: 'Password-lunga-2026',
  });
  expect(await screen.findByText(/riceve un invito/)).toBeInTheDocument();
});

test('pending invitations are listed with the name the company typed and can be cancelled', async () => {
  const { calls } = mockServer({
    'GET /members': () => ({ status: 200, json: LIST }),
    'DELETE /members/invites/11111111-1111-4111-8111-111111111111': () => ({
      status: 200,
      json: { ok: true },
    }),
  });
  const user = userEvent.setup();
  wrap({ ...(ME as Me), role: 'ADMIN' }, <Members />);
  expect(await screen.findByText('Paolo Neri')).toBeInTheDocument();
  expect(screen.getByText('Inviti in attesa')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Annulla invito — Paolo Neri' }));
  await waitFor(() =>
    expect(calls.map((c) => c.key)).toContain(
      'DELETE /members/invites/11111111-1111-4111-8111-111111111111',
    ),
  );
});

test('the invited person accepts or declines from the banner', async () => {
  const id = '22222222-2222-4222-8222-222222222222';
  const { calls } = mockServer({
    [`POST /me/invitations/${id}/accept`]: () => ({
      status: 200,
      json: { ok: true, companyId: 'c2' },
    }),
    [`POST /me/invitations/${id}/decline`]: () => ({ status: 200, json: { ok: true } }),
  });
  const me = {
    ...(ME as Me),
    invitations: [
      {
        id,
        role: 'VIEWER',
        expiresAt: '2026-12-19T10:00:00.000Z',
        company: { id: 'c2', name: 'Logistica Beta' },
      },
    ],
  } as Me;
  const user = userEvent.setup();
  wrap(me, <InvitationsBanner />);
  expect(screen.getByText('Logistica Beta ti invita come Sola lettura.')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Rifiuta' }));
  await user.click(screen.getByRole('button', { name: 'Accetta' }));
  await waitFor(() =>
    expect(calls.map((c) => c.key)).toEqual([
      `POST /me/invitations/${id}/decline`,
      `POST /me/invitations/${id}/accept`,
    ]),
  );
});

test('no invitations, no banner', () => {
  mockServer({});
  const { container } = wrap(ME as Me, <InvitationsBanner />);
  expect(container).toBeEmptyDOMElement();
});
