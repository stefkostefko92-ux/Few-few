import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Messages } from '@/pages/Messages';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Chat with the drivers (SPEC inv. 51–52): what is typed to one driver never goes to another (M24). */
afterEach(() => vi.unstubAllGlobals());

const DISPATCHER = { ...ME, role: 'DISPATCHER' } as Me;
const chat = (driverId: string, name: string) => ({
  driverId,
  name,
  active: true,
  lastAt: null,
  unread: 0,
});
const CHATS = () => ({
  status: 200,
  json: { chats: [chat('d1', 'Mario Rossi'), chat('d2', 'Luca Verdi')] },
});
const EMPTY = () => ({ status: 200, json: { messages: [] } });

const wrap = () =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={DISPATCHER}>
        <MemoryRouter initialEntries={['/messaggi/d1']}>
          <Routes>
            <Route path="/messaggi/:driverId" element={<Messages />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

test('a draft stays with its driver: switching driver never sends it to the other one', async () => {
  const server = mockServer({
    'GET /chats': CHATS,
    'GET /chats/d1': EMPTY,
    'GET /chats/d2': EMPTY,
    'POST /chats/d2': () => ({ status: 201, json: { message: { id: 'm1' } } }),
  });
  wrap();
  const box = await screen.findByLabelText('Scrivi a Mario Rossi…');
  await userEvent.type(box, 'Carico pronto al cancello 3');

  await userEvent.click(screen.getByRole('link', { name: /Luca Verdi/ }));
  const other = await screen.findByLabelText('Scrivi a Luca Verdi…');
  expect(other).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Invia' })).toBeDisabled();

  await userEvent.type(other, 'Ciao Luca');
  await userEvent.click(screen.getByRole('button', { name: 'Invia' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /chats/d2')?.body).toEqual({
      body: 'Ciao Luca',
    }),
  );
  expect(server.calls.some((c) => c.key === 'POST /chats/d1')).toBe(false);

  // Back to Mario: his draft is still there, unsent.
  await userEvent.click(screen.getByRole('link', { name: /Mario Rossi/ }));
  expect(await screen.findByLabelText('Scrivi a Mario Rossi…')).toHaveValue(
    'Carico pronto al cancello 3',
  );
});

test('a list that does not load says why instead of looking empty', async () => {
  mockServer({
    'GET /chats': () => ({ status: 500, json: { error: 'INTERNAL' } }),
    'GET /chats/d1': EMPTY,
  });
  wrap();
  expect(await screen.findByRole('alert')).toHaveTextContent('Qualcosa non ha funzionato');
  expect(screen.queryByText('Ancora nessun autista.')).not.toBeInTheDocument();
});
