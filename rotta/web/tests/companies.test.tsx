import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { SubscriptionBanner } from '@/app/SubscriptionBanner';
import { I18nProvider } from '@/i18n/I18n';
import { Companies } from '@/master/Companies';
import { InvitePage } from '@/pages/Invite';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Фирми, покана и абонамент (SPEC инв. 65). */

afterEach(() => vi.unstubAllGlobals());

const MASTER = { ...ME, company: null, companies: [], role: null, platformAdmin: true } as Me;
const wrap = (me: Me, ui: React.ReactNode) => (
  <I18nProvider locale="it">
    <SessionProvider me={me}>
      <MemoryRouter>{ui}</MemoryRouter>
    </SessionProvider>
  </I18nProvider>
);
const row = {
  id: 'c1',
  name: 'Trasporti Neri',
  vatNumber: 'IT01234567890',
  createdAt: '2026-12-02T10:00:00.000Z',
  owner: { name: 'Ada Neri', email: 'ada@neri.invalid' },
  pendingInvite: null,
  drivers: 3,
  maxDrivers: 5,
  subscription: { kind: 'expired', until: '2026-11-30T10:00:00.000Z' },
  closureScheduledFor: null,
  contractParty: null,
};

test('a new company without mail shows the invitation link once', async () => {
  const server = mockServer({
    'GET /master/companies': () => ({ status: 200, json: { companies: [row] } }),
    'POST /master/companies': () => ({
      status: 201,
      json: {
        company: { id: 'c2' },
        invite: { sent: false, url: 'https://rotta.test/invito/abcdefghijklmnopqrstuvwx' },
      },
    }),
  });
  renderWithQuery(wrap(MASTER, <Companies />));
  expect(await screen.findByText('Scaduto')).toBeInTheDocument();
  expect(screen.getByText('3')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Azienda'), 'Trasporti Bianchi');
  await userEvent.type(screen.getByLabelText('Nome del titolare'), 'Lucia Bianchi');
  await userEvent.type(screen.getByLabelText('Email del titolare'), 'lucia@bianchi.invalid');
  await userEvent.click(screen.getByRole('button', { name: /Crea e invita/ }));
  expect(await screen.findByTestId('invite-url')).toHaveTextContent(
    '/invito/abcdefghijklmnopqrstuvwx',
  );
  expect(server.calls.find((c) => c.key === 'POST /master/companies')?.body).toEqual({
    name: 'Trasporti Bianchi',
    ownerName: 'Lucia Bianchi',
    ownerEmail: 'lucia@bianchi.invalid',
    trialDays: 30,
  });
});

test('extending asks for a reason, then password and code', async () => {
  const server = mockServer({
    'GET /master/companies': () => ({ status: 200, json: { companies: [row] } }),
    'POST /master/companies/c1/extend': () => ({
      status: 200,
      json: { subscription: { kind: 'active', until: '2027-01-01T10:00:00.000Z' } },
    }),
  });
  renderWithQuery(wrap(MASTER, <Companies />));
  await userEvent.click(await screen.findByRole('button', { name: /Proroga/ }));
  const form = await screen.findByRole('dialog', { name: /Proroga — Trasporti Neri/ });
  await userEvent.type(within(form).getByLabelText('Motivo'), 'Bonifico 2 dicembre');
  await userEvent.click(within(form).getByRole('button', { name: /Proroga/ }));
  const auth = await screen.findByRole('dialog', { name: 'Conferma con password e codice' });
  await userEvent.type(within(auth).getByLabelText('Password attuale'), 'pw');
  await userEvent.type(within(auth).getByLabelText('Codice'), '123456');
  await userEvent.click(within(auth).getByRole('button', { name: /Conferma/ }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /master/companies/c1/extend')?.body).toEqual({
      days: 30,
      maxDrivers: 5,
      reason: 'Bonifico 2 dicembre',
      password: 'pw',
      totpCode: '123456',
    }),
  );
});

test('the invitation: the terms are accepted, the two passwords must match; then the way to sign in', async () => {
  const server = mockServer({
    'GET /invite/abcdefghijklmnopqrstuvwx': () => ({
      status: 200,
      json: {
        company: 'Trasporti Neri',
        email: 'ada@neri.invalid',
        terms: {
          version: '2026-12',
          conditionsUrl: 'https://rotta.test/condizioni.pdf',
          dpaUrl: 'https://rotta.test/dpa.pdf',
        },
      },
    }),
    'POST /invite/abcdefghijklmnopqrstuvwx': () => ({ status: 200, json: { ok: true } }),
  });
  renderWithQuery(
    <I18nProvider locale="it">
      <InvitePage token="abcdefghijklmnopqrstuvwx" />
    </I18nProvider>,
  );
  expect(await screen.findByText(/Trasporti Neri ti ha invitato/)).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Nuova password'), 'una-password-lunga');
  await userEvent.type(screen.getByLabelText('Ripeti la password'), 'una-password-lungx');
  expect(screen.getByRole('link', { name: /Accordo art\. 28 GDPR/ })).toHaveAttribute(
    'href',
    'https://rotta.test/dpa.pdf',
  );
  expect(screen.getByRole('button', { name: /Salva la password/ })).toBeDisabled();
  await userEvent.click(screen.getByRole('checkbox', { name: /versione 2026-12/ }));
  await userEvent.click(screen.getByRole('button', { name: /Salva la password/ }));
  expect(await screen.findByText('Le due password non coincidono.')).toBeInTheDocument();
  await userEvent.clear(screen.getByLabelText('Ripeti la password'));
  await userEvent.type(screen.getByLabelText('Ripeti la password'), 'una-password-lunga');
  await userEvent.click(screen.getByRole('button', { name: /Salva la password/ }));
  expect(await screen.findByRole('button', { name: /Vai all'accesso/ })).toBeInTheDocument();
  expect(server.calls.find((c) => c.key === 'POST /invite/abcdefghijklmnopqrstuvwx')?.body).toEqual(
    { password: 'una-password-lunga', termsVersion: '2026-12' },
  );
});

test('a used invitation says so', async () => {
  mockServer({
    'GET /invite/abcdefghijklmnopqrstuvwx': () => ({ status: 410, json: { error: 'INVITE_USED' } }),
  });
  renderWithQuery(
    <I18nProvider locale="it">
      <InvitePage token="abcdefghijklmnopqrstuvwx" />
    </I18nProvider>,
  );
  expect(await screen.findByText(/già stato usato/)).toBeInTheDocument();
});

test('the banner: expired is an alert that data can still be exported; unlimited shows nothing', () => {
  const me = (subscription: unknown) => ({ ...ME, company: { ...ME.company, subscription } }) as Me;
  const { unmount } = renderWithQuery(
    wrap(
      me({ kind: 'expired', until: '2026-11-30T10:00:00.000Z', maxDrivers: 5, drivers: 3 }),
      <SubscriptionBanner />,
    ),
  );
  expect(screen.getByRole('alert')).toHaveTextContent(/esportare i dati/);
  unmount();
  renderWithQuery(
    wrap(
      me({ kind: 'unlimited', until: null, maxDrivers: null, drivers: 3 }),
      <SubscriptionBanner />,
    ),
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

test('M24: an invitation that cannot be read now is not called invalid; it can be asked again', async () => {
  let up = false;
  mockServer({
    'GET /invite/abcdefghijklmnopqrstuvwx': () =>
      up
        ? {
            status: 200,
            json: { company: 'Trasporti Neri', email: 'ada@neri.invalid', terms: null },
          }
        : { status: 429, json: { error: 'RATE_LIMITED' } },
  });
  renderWithQuery(
    <I18nProvider locale="it">
      <InvitePage token="abcdefghijklmnopqrstuvwx" />
    </I18nProvider>,
  );
  expect(await screen.findByRole('alert')).not.toHaveTextContent('Invito non valido');
  up = true;
  await userEvent.click(screen.getByRole('button', { name: 'Riprova' }));
  expect(await screen.findByText(/Trasporti Neri ti ha invitato/)).toBeInTheDocument();
});
