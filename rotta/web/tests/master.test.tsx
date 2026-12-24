import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { Shell } from '@/app/Shell';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Integrations } from '@/master/Integrations';
import { Payments } from '@/master/Payments';
import { Releases } from '@/master/Releases';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Мастър панелът — интеграциите (SPEC инв. 63). */

afterEach(() => vi.unstubAllGlobals());

const MASTER = { ...ME, company: null, companies: [], role: null, platformAdmin: true } as Me;
const none = { source: 'none', value: null, secretSet: false, updatedAt: null, updatedBy: null };
const settings = (over: Record<string, unknown> = {}) => ({
  settings: {
    smtp: {
      source: 'panel',
      value: {
        host: 'smtp-relay.brevo.com',
        port: 2525,
        user: '9a1b2c001@smtp-brevo.com',
        fromEmail: 'pod@rotta.invalid',
        fromName: 'Rotta',
      },
      secretSet: true,
      updatedAt: '2026-12-02T10:00:00.000Z',
      updatedBy: 'Stefan',
    },
    opencage: { ...none, source: 'env', value: {}, secretSet: true },
    osrm: none,
    firebase: none,
    vertex: none,
    ...over,
  },
});

const wrap = (me: Me, ui: React.ReactNode) => (
  <I18nProvider locale="it">
    <SessionProvider me={me}>{ui}</SessionProvider>
  </I18nProvider>
);

test('only the platform admin sees “Master”; without a company the company pages are hidden', () => {
  mockServer({ 'GET /chats': () => ({ status: 200, json: { chats: [] } }) });
  const shell = (me: Me) =>
    wrap(
      me,
      <MemoryRouter>
        <Routes>
          <Route path="*" element={<Shell live={false} />} />
        </Routes>
      </MemoryRouter>,
    );
  const { unmount } = renderWithQuery(shell(MASTER));
  const nav = screen.getByRole('navigation', { name: 'Rotta' });
  expect(within(nav).getByRole('link', { name: /Master/ })).toBeInTheDocument();
  expect(within(nav).queryByRole('link', { name: /Viaggi/ })).not.toBeInTheDocument();
  unmount();
  renderWithQuery(shell({ ...(ME as Me), role: 'OWNER' }));
  expect(screen.queryByRole('link', { name: /Master/ })).not.toBeInTheDocument();
  renderWithQuery(shell({ ...MASTER, support: { includePositions: false, includeFiles: false } }));
  expect(screen.queryAllByRole('link', { name: /Master/ })).toHaveLength(0);
});

test('saving asks for password and code; an empty key keeps the old one; the port is a number', async () => {
  const server = mockServer({
    'GET /master/settings': () => ({ status: 200, json: settings() }),
    'PUT /master/settings/smtp': [
      () => ({ status: 401, json: { error: 'REAUTH_FAILED' } }),
      () => ({ status: 200, json: settings() }),
    ],
  });
  renderWithQuery(wrap(MASTER, <Integrations />));
  const card = (await screen.findByRole('heading', { name: 'Posta · Brevo SMTP' })).closest(
    'section',
  ) as HTMLElement;
  expect(within(card).getByText('Dal pannello')).toBeInTheDocument();
  expect(within(card).getByLabelText('Chiave SMTP')).toHaveValue('');
  await userEvent.click(within(card).getByRole('radio', { name: '587' }));
  await userEvent.click(within(card).getByRole('button', { name: /Salva/ }));

  const dialog = await screen.findByRole('dialog', { name: 'Conferma con password e codice' });
  await userEvent.type(within(dialog).getByLabelText('Password attuale'), 'pw-master');
  await userEvent.type(within(dialog).getByLabelText('Codice'), '123456');
  await userEvent.click(within(dialog).getByRole('button', { name: /Conferma/ }));
  expect(await within(dialog).findByText('Password o codice non corretti.')).toBeInTheDocument();

  await userEvent.type(within(dialog).getByLabelText('Codice'), '654321');
  await userEvent.click(within(dialog).getByRole('button', { name: /Conferma/ }));
  const puts = server.calls.filter((c) => c.key === 'PUT /master/settings/smtp');
  expect(puts).toHaveLength(2);
  expect(puts[1]!.body).toEqual({
    host: 'smtp-relay.brevo.com',
    user: '9a1b2c001@smtp-brevo.com',
    fromEmail: 'pod@rotta.invalid',
    fromName: 'Rotta',
    port: 587,
    password: 'pw-master',
    totpCode: '654321',
  });
  expect(await screen.findByText(/Salvato/)).toBeInTheDocument();
});

test('“Prova” says what does not work, in words', async () => {
  mockServer({
    'GET /master/settings': () => ({ status: 200, json: settings() }),
    'POST /master/settings/smtp/test': () => ({
      status: 200,
      json: { ok: false, error: 'SMTP_CONNECT' },
    }),
  });
  renderWithQuery(wrap(MASTER, <Integrations />));
  const card = (await screen.findByRole('heading', { name: 'Posta · Brevo SMTP' })).closest(
    'section',
  ) as HTMLElement;
  await userEvent.click(within(card).getByRole('button', { name: /Prova/ }));
  expect(await within(card).findByText(/prova 2525/)).toBeInTheDocument();
});

test('a new APK is uploaded, then published with password and code', async () => {
  const release = {
    id: 'r14',
    versionCode: 14,
    versionName: '1.4.0',
    minSupported: 9,
    sha256: 'ab'.repeat(32),
    sizeBytes: 3_100_000,
    active: false,
    createdAt: '2026-12-02T10:00:00.000Z',
    publishedAt: null,
  };
  const server = mockServer({
    'GET /master/releases': [
      () => ({ status: 200, json: { releases: [], enabled: true } }),
      () => ({ status: 200, json: { releases: [release], enabled: true } }),
      () => ({ status: 200, json: { releases: [{ ...release, active: true }], enabled: true } }),
    ],
    'POST /master/releases': () => ({ status: 201, json: { release } }),
    'POST /master/releases/r14/publish': () => ({
      status: 200,
      json: { release: { ...release, active: true } },
    }),
  });
  renderWithQuery(wrap(MASTER, <Releases />));
  await userEvent.upload(
    await screen.findByLabelText('File APK'),
    new File(['PK'], 'rotta.apk', { type: 'application/vnd.android.package-archive' }),
  );
  // Version and code come from the APK itself: no field to type them in (SPEC inv. 64).
  expect(screen.queryByLabelText('Codice versione')).toBeNull();
  await userEvent.type(screen.getByLabelText(/Minima supportata/), '9');
  await userEvent.click(screen.getByRole('button', { name: /Carica/ }));
  expect(
    await screen.findByText('Caricata la 1.4.0 (codice 14). Pubblicala quando vuoi.'),
  ).toBeInTheDocument();
  expect(server.calls.find((c) => c.key === 'POST /master/releases')?.search).toBe(
    '?minSupported=9',
  );

  await userEvent.click(await screen.findByRole('button', { name: /Pubblica/ }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.type(within(dialog).getByLabelText('Password attuale'), 'pw');
  await userEvent.type(within(dialog).getByLabelText('Codice'), '123456');
  await userEvent.click(within(dialog).getByRole('button', { name: /Conferma/ }));
  expect(await screen.findByText('Pubblicata')).toBeInTheDocument();
  expect(server.calls.find((c) => c.key === 'POST /master/releases/r14/publish')?.body).toEqual({
    password: 'pw',
    totpCode: '123456',
  });
});

test('an APK that is not the customer app is refused with the reason; an empty minimum is not sent', async () => {
  const server = mockServer({
    'GET /master/releases': () => ({ status: 200, json: { releases: [], enabled: true } }),
    'POST /master/releases': () => ({ status: 422, json: { error: 'WRONG_APP' } }),
  });
  renderWithQuery(wrap(MASTER, <Releases />));
  await userEvent.upload(
    await screen.findByLabelText('File APK'),
    new File(['PK'], 'rotta-demo.apk', { type: 'application/vnd.android.package-archive' }),
  );
  await userEvent.click(screen.getByRole('button', { name: /Carica/ }));
  expect(
    await screen.findByText(
      "Questo APK non è l'app Rotta per i clienti: è la demo o una build di prova.",
    ),
  ).toBeInTheDocument();
  expect(server.calls.find((c) => c.key === 'POST /master/releases')?.search).toBe('');
});

test('payments that do not load never read as “nothing to invoice” or “no disputes” (M24)', async () => {
  mockServer({
    'GET /master/billing/payments': () => ({ status: 500, json: { error: 'INTERNAL' } }),
    'GET /master/billing/disputes': () => ({ status: 500, json: { error: 'INTERNAL' } }),
  });
  renderWithQuery(
    <I18nProvider locale="it">
      <Payments />
    </I18nProvider>,
  );
  await vi.waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
  expect(screen.queryByText('Niente da fatturare.')).not.toBeInTheDocument();
  expect(screen.queryByText('Nessun pagamento ancora.')).not.toBeInTheDocument();
  expect(screen.queryByText('Nessuna contestazione.')).not.toBeInTheDocument();
});

test('M24: a Firebase field in the wrong form is said before the password and code', async () => {
  const server = mockServer({
    'GET /master/settings': () => ({ status: 200, json: settings() }),
    'GET /master/settings/firebase/health': () => ({ status: 404, json: { error: 'NOT_FOUND' } }),
  });
  renderWithQuery(wrap(MASTER, <Integrations />));
  const card = (await screen.findByLabelText('Sender ID')).closest('section') as HTMLElement;
  await userEvent.type(within(card).getByLabelText('Sender ID'), '12ab');
  await userEvent.click(within(card).getByRole('button', { name: /Salva/ }));
  expect(within(card).getByText('Da 6 a 20 cifre.')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(server.calls.some((c) => c.key === 'PUT /master/settings/firebase')).toBe(false);
});

test('108: Vertex AI — the project and the service account file, no region field; the probe error is said', async () => {
  const SA = '{"type":"service_account","project_id":"rotta-ai-eu"}';
  const server = mockServer({
    'GET /master/settings': () => ({ status: 200, json: settings() }),
    'GET /master/settings/firebase/health': () => ({ status: 404, json: { error: 'NOT_FOUND' } }),
    'PUT /master/settings/vertex': () => ({
      status: 200,
      json: settings({
        vertex: { ...none, source: 'panel', value: { projectId: 'rotta-ai-eu' }, secretSet: true },
      }),
    }),
    'POST /master/settings/vertex/test': () => ({
      status: 200,
      json: { ok: false, error: 'VERTEX_AUTH' },
    }),
  });
  renderWithQuery(wrap(MASTER, <Integrations />));
  const card = (
    await screen.findByRole('heading', { name: 'Commesse da documenti · Vertex AI' })
  ).closest('section') as HTMLElement;
  expect(within(card).queryByLabelText(/Regione|Region/)).not.toBeInTheDocument();
  await userEvent.type(within(card).getByLabelText('ID progetto Google Cloud'), 'rotta-ai-eu');
  await userEvent.upload(
    within(card).getByLabelText('Service account (JSON)'),
    new File([SA], 'sa.json', { type: 'application/json' }),
  );
  await within(card).findByText('File caricato: si salva con «Salva».');
  await userEvent.click(within(card).getByRole('button', { name: /Salva/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Conferma con password e codice' });
  await userEvent.type(within(dialog).getByLabelText('Password attuale'), 'pw-master');
  await userEvent.type(within(dialog).getByLabelText('Codice'), '123456');
  await userEvent.click(within(dialog).getByRole('button', { name: /Conferma/ }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'PUT /master/settings/vertex')?.body).toEqual({
      projectId: 'rotta-ai-eu',
      secret: SA,
      password: 'pw-master',
      totpCode: '123456',
    }),
  );
  await userEvent.click(within(card).getByRole('button', { name: /Prova/ }));
  expect(await within(card).findByText('Google ha rifiutato il service account.')).toBeVisible();
});
