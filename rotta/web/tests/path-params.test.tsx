import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SessionProvider } from '@/app/session';
import type { Me } from '@/api/schemas';
import { I18nProvider } from '@/i18n/I18n';
import { api } from '@/api/client';
import { TripDetailPage } from '@/pages/TripDetail';
import { InvoiceDetail } from '@/pages/InvoiceDetail';
import { Messages } from '@/pages/Messages';
import { CommessaEditor } from '@/commesse/CommessaEditor';
import { TripEditor } from '@/pages/TripEditor';
import { z } from 'zod';
import { ME, mockServer, renderWithQuery } from './helpers';

/**
 * Client-side path traversal: React Router декодира `%2F`, `%3F` и `%23` в параметрите, затова id от пътя не
 * бива да стига до адреса на заявка, без да е проверено (ревю за сигурност, 05.12.2026).
 */

afterEach(() => vi.unstubAllGlobals());

const page = (path: string, pattern: string, element: React.ReactElement) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={pattern} element={element} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

const ATTACKS = [
  '..%2Fmembers%3Fx%3D1',
  't1%2Fpositions%3Fpurpose%3DSECURITY%23',
  '..%2F..%2Faudit',
];

test.each([
  ['/viaggi/', '/viaggi/:id', <TripDetailPage key="t" />],
  ['/fatture/', '/fatture/:id', <InvoiceDetail key="i" />],
  ['/messaggi/', '/messaggi/:driverId', <Messages key="m" />],
  ['/commesse/', '/commesse/:id', <CommessaEditor key="c" />],
])(
  '%s: a crafted id never reaches the API and the page says not found',
  async (prefix, pattern, el) => {
    for (const attack of ATTACKS) {
      const { calls } = mockServer({ 'GET /chats': () => ({ status: 200, json: { chats: [] } }) });
      const view = page(prefix + attack, pattern, el);
      expect(await screen.findByText(/Non trovato/)).toBeInTheDocument();
      const keys = calls.map((c) => c.key);
      expect(keys.filter((k) => /members|positions|audit|\.\./.test(k))).toEqual([]);
      expect(calls.every((c) => c.search === '')).toBe(true);
      view.unmount();
    }
  },
);

test('the trip editor with a crafted id is not a blank new trip', async () => {
  const { calls } = mockServer({});
  page('/viaggi/..%2Fmembers/modifica', '/viaggi/:id/modifica', <TripEditor />);
  expect(await screen.findByText(/Non trovato/)).toBeInTheDocument();
  expect(calls.filter((c) => c.key.includes('members'))).toEqual([]);
});

test('the client refuses dot segments, fragments and backslashes in any path', async () => {
  const { calls } = mockServer({});
  for (const bad of ['/trips/../members', '/trips/./x', '/trips/a#b', '/trips/a\\b', '/..']) {
    await expect(api('GET', bad, z.unknown())).rejects.toMatchObject({ code: 'BAD_PATH' });
  }
  expect(calls).toEqual([]);
});
