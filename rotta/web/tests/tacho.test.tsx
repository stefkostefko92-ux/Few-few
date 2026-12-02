import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Tacho } from '@/pages/Tacho';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Тахографът в уеба (SPEC инв. 69). */
afterEach(() => vi.unstubAllGlobals());

const drivers = {
  drivers: [
    {
      id: 'dr1',
      firstName: 'Mario',
      lastName: 'Rossi',
      phone: null,
      locale: 'it',
      active: true,
      devices: [],
      account: null,
    },
  ],
};

test('upload the card: the name mismatch is said; the day bars and possible infringements show', async () => {
  const server = mockServer({
    'GET /drivers': () => ({ status: 200, json: drivers }),
    'POST /tacho/files': () => ({
      status: 201,
      json: {
        id: 'f1',
        activities: 42,
        nameMatches: false,
        cardNumber: 'I100000555444300',
        holder: 'LUCA VERDI',
        expiry: '2029-05-31T00:00:00.000Z',
        periodFrom: '2026-11-04T00:00:00.000Z',
        periodTo: '2026-12-02T00:00:00.000Z',
      },
    }),
    'GET /tacho/drivers/dr1': () => ({
      status: 200,
      json: {
        days: [
          { date: '2026-12-01', driving: 300, work: 30, available: 0, rest: 1110, unknown: 0 },
        ],
        infringements: [
          { kind: 'CONTINUOUS_DRIVING', at: '2026-12-01T11:00:00.000Z', value: 300, limit: 270 },
        ],
        activities: [
          { start: '2026-12-01T00:00:00.000Z', end: '2026-12-01T06:00:00.000Z', kind: 'REST' },
          { start: '2026-12-01T06:00:00.000Z', end: '2026-12-01T11:00:00.000Z', kind: 'DRIVING' },
        ],
        lastImport: {
          createdAt: '2026-12-02T09:00:00.000Z',
          downloadedAt: '2026-12-02T08:00:00.000Z',
        },
      },
    }),
  });
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>
        <Tacho />
      </SessionProvider>
    </I18nProvider>,
  );
  await screen.findByRole('option', { name: 'Mario Rossi' });
  await userEvent.selectOptions(screen.getByLabelText('Autista'), 'dr1');
  expect(
    await screen.findByText(
      'Guida continua di 5 h 00 senza la pausa di 45 minuti (massimo 4 h 30)',
    ),
  ).toBeInTheDocument();
  expect(screen.getByText(/Calcolo indicativo/)).toBeInTheDocument();
  await userEvent.upload(
    screen.getByLabelText('Carica il file della carta'),
    new File([new Uint8Array([1, 2, 3])], 'C_ROSSI.ddd'),
  );
  expect(await screen.findByText(/Caricato: 42 attività/)).toBeInTheDocument();
  expect(screen.getByText(/intestata a LUCA VERDI/)).toBeInTheDocument();
  const call = server.calls.find((c) => c.key === 'POST /tacho/files');
  expect(call).toBeTruthy();
});
