import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Trips } from '@/pages/Trips';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Over 500 trips in the period the server sends the newest and says so; the page tells the office. */
afterEach(() => vi.unstubAllGlobals());

test('trips: a truncated period says so and asks to narrow the dates', async () => {
  mockServer({ 'GET /trips': () => ({ status: 200, json: { trips: [], truncated: true } }) });
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>
        <MemoryRouter>
          <Trips />
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );
  expect(await screen.findByText(/più di 500 viaggi/)).toBeInTheDocument();
});
