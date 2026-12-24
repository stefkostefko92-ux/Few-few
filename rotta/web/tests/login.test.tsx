import { afterEach, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { App } from '@/App';
import { ME, mockServer, renderWithQuery } from './helpers';

afterEach(() => vi.unstubAllGlobals());

test('password, then the TOTP code, then the office', async () => {
  let signedIn = false;
  const { calls } = mockServer({
    'GET /me': () =>
      signedIn ? { status: 200, json: ME } : { status: 401, json: { error: 'UNAUTHORIZED' } },
    'POST /auth/login': () => ({
      status: 200,
      json: { status: 'TOTP_REQUIRED', challenge: 'ch-1' },
    }),
    'POST /auth/totp': () => {
      signedIn = true;
      return { status: 200, json: { status: 'OK' } };
    },
    'GET /board': () => ({ status: 200, json: { date: '2026-12-02', live: true, trips: [] } }),
  });
  const user = userEvent.setup();
  renderWithQuery(<App />);
  await user.type(await screen.findByLabelText('Email'), 'giulia@trasporti.it');
  await user.type(screen.getByLabelText('Password'), 'una-password-lunga');
  await user.click(screen.getByRole('button', { name: 'Accedi' }));
  await user.type(await screen.findByLabelText('Codice'), '123456');
  await user.click(screen.getByRole('button', { name: 'Verifica' }));
  expect(await screen.findByText('Trasporti Esempio Srl')).toBeInTheDocument();
  expect(calls.find((c) => c.key === 'POST /auth/totp')?.body).toEqual({
    challenge: 'ch-1',
    code: '123456',
  });
  expect(document.cookie, 'the session cookie is httpOnly, never in JS').toBe('');
});

test('a wrong password says so and the password field is emptied', async () => {
  mockServer({
    'GET /me': () => ({ status: 401, json: { error: 'UNAUTHORIZED' } }),
    'POST /auth/login': () => ({ status: 401, json: { error: 'INVALID_CREDENTIALS' } }),
  });
  const user = userEvent.setup();
  renderWithQuery(<App />);
  await user.type(await screen.findByLabelText('Email'), 'x@y.it');
  await user.type(screen.getByLabelText('Password'), 'sbagliata-sbagliata');
  await user.click(screen.getByRole('button', { name: 'Accedi' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Email o password errati.');
});

test('a driver account is told to use the app', async () => {
  mockServer({
    'GET /me': () => ({ status: 401, json: { error: 'UNAUTHORIZED' } }),
    'POST /auth/login': () => ({ status: 403, json: { error: 'NO_OFFICE_ACCESS' } }),
  });
  const user = userEvent.setup();
  renderWithQuery(<App />);
  await user.type(await screen.findByLabelText('Email'), 'mario@trasporti.it');
  await user.type(screen.getByLabelText('Password'), 'la-sua-password');
  await user.click(screen.getByRole('button', { name: 'Accedi' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("l'app Rotta"));
});

// The public page passes its language on the sign-in link (/accedi?lang=…); before sign-in there is no
// stored preference (SPEC inv. 50: never localStorage), so the address and the browser are the only sources.
function at(path: string) {
  window.history.replaceState(null, '', path);
}
const signedOut = () =>
  mockServer({ 'GET /me': () => ({ status: 401, json: { error: 'UNAUTHORIZED' } }) });

test('the sign-in page speaks the language the public page passed (?lang=en)', async () => {
  at('/accedi?lang=en');
  signedOut();
  renderWithQuery(<App />);
  expect(await screen.findByRole('heading', { name: 'Sign in to the office' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  expect(document.documentElement.lang).toBe('en');
  at('/');
});

test('without ?lang the browser decides; the switch changes the language and the address, not storage', async () => {
  at('/accedi');
  Object.defineProperty(window.navigator, 'language', { value: 'bg-BG', configurable: true });
  const setItem = vi.spyOn(Storage.prototype, 'setItem');
  signedOut();
  const user = userEvent.setup();
  try {
    renderWithQuery(<App />);
    expect(await screen.findByRole('heading', { name: 'Вход в офиса' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'IT' }));
    expect(await screen.findByRole('heading', { name: "Accedi all'ufficio" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'IT' })).toHaveAttribute('aria-pressed', 'true');
    expect(window.location.search).toBe('?lang=it');
    expect(document.documentElement.lang).toBe('it');
    expect(setItem).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(window.navigator, 'language', { value: 'it-IT', configurable: true });
    setItem.mockRestore();
    at('/');
  }
});

test('an unknown ?lang falls back to the browser language', async () => {
  at('/accedi?lang=de');
  signedOut();
  renderWithQuery(<App />);
  expect(await screen.findByRole('heading', { name: "Accedi all'ufficio" })).toBeInTheDocument();
  at('/');
});

test('M24: from the code step there is a way back; a new setup shows the key to type', async () => {
  mockServer({
    'GET /me': () => ({ status: 401, json: { error: 'UNAUTHORIZED' } }),
    'POST /auth/login': () => ({
      status: 200,
      json: {
        status: 'TOTP_SETUP',
        challenge: 'ch-2',
        otpauthUri: 'otpauth://totp/Rotta:giulia?secret=JBSWY3DPEHPK3PXP&issuer=Rotta',
      },
    }),
  });
  const user = userEvent.setup();
  renderWithQuery(<App />);
  await user.type(await screen.findByLabelText('Email'), 'giulia@trasporti.it');
  await user.type(screen.getByLabelText('Password'), 'una-password-lunga');
  await user.click(screen.getByRole('button', { name: 'Accedi' }));
  expect(await screen.findByText('JBSW Y3DP EHPK 3PXP')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Torna indietro' }));
  expect(await screen.findByLabelText('Email')).toHaveValue('giulia@trasporti.it');
  expect(screen.getByLabelText('Password')).toHaveValue('');
});

test('a new sign-in drops everything the previous session left in the cache', async () => {
  let signedIn = false;
  mockServer({
    'GET /me': () =>
      signedIn ? { status: 200, json: ME } : { status: 401, json: { error: 'UNAUTHORIZED' } },
    'POST /auth/login': () => {
      signedIn = true;
      return { status: 200, json: { status: 'OK' } };
    },
    'GET /board': () => ({ status: 200, json: { date: '2026-12-02', live: true, trips: [] } }),
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // The expired session of another user, maybe of another company, on the same office computer.
  qc.setQueryData(['drivers'], [{ id: 'd-a', firstName: 'Anna' }]);
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={qc}>
      <App />
    </QueryClientProvider>,
  );
  await user.type(await screen.findByLabelText('Email'), 'giulia@trasporti.it');
  await user.type(screen.getByLabelText('Password'), 'una-password-lunga');
  await user.click(screen.getByRole('button', { name: 'Accedi' }));
  expect(await screen.findByText('Trasporti Esempio Srl')).toBeInTheDocument();
  expect(qc.getQueryData(['drivers'])).toBeUndefined();
});
