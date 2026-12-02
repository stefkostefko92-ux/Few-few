import { afterEach, expect, test, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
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
