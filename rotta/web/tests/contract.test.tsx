import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Companies } from '@/master/Companies';
import { TermsConfig } from '@/master/TermsConfig';
import { Closure } from '@/settings/Closure';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Готовият договор от мастър панела и краят на договора от офиса (SPEC инв. 31, 67). */

beforeEach(() => {
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const MASTER = { ...ME, company: null, companies: [], role: null, platformAdmin: true } as Me;
const OWNER = { ...ME, role: 'OWNER' } as Me;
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
  maxDrivers: null,
  subscription: { kind: 'trial', until: '2026-12-30T10:00:00.000Z' },
  closureScheduledFor: null,
  contractParty: null,
};

test('the contract: our side is filled in; the company’s data comes from the list; the PDF is downloaded', async () => {
  const server = mockServer({
    'GET /master/companies': () => ({ status: 200, json: { companies: [row] } }),
    'POST /master/contracts': () => ({ status: 200, json: {} }),
  });
  renderWithQuery(wrap(MASTER, <Companies />));
  await userEvent.click(await screen.findByRole('button', { name: /^Contratto$/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Contratto — Trasporti Neri' });
  expect(dialog).toHaveTextContent(/dati di Carbon Stealth VCC sono già nel contratto/);
  expect(within(dialog).getByLabelText('Ragione sociale')).toHaveValue('Trasporti Neri');
  expect(within(dialog).getByLabelText('Legale rappresentante')).toHaveValue('Ada Neri');
  await userEvent.type(
    within(dialog).getByLabelText('Sede legale (indirizzo completo)'),
    'Via Po 1, Torino',
  );
  await userEvent.click(within(dialog).getByRole('button', { name: /Scarica il contratto/ }));
  await vi.waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
  expect(server.calls.find((c) => c.key === 'POST /master/contracts')?.body).toEqual({
    companyId: 'c1',
    party: {
      ragioneSociale: 'Trasporti Neri',
      sedeLegale: 'Via Po 1, Torino',
      partitaIva: 'IT01234567890',
      rappresentante: 'Ada Neri',
      qualifica: 'legale rappresentante',
      email: 'ada@neri.invalid',
    },
  });
});

test('the terms card fills in Rotta’s own texts with one click', async () => {
  mockServer({
    'GET /master/billing/config': () => ({
      status: 200,
      json: {
        config: {
          environment: 'SANDBOX',
          active: false,
          keySet: false,
          webhook: false,
          disputes: false,
        },
        webhookUrl: 'https://rotta.test/api/revolut/webhook',
        terms: null,
        builtInTerms: {
          version: '2026-12',
          conditionsUrl: 'https://rotta.test/legale/condizioni-abbonamento-2026-12.pdf',
          dpaUrl: 'https://rotta.test/legale/accordo-art28-2026-12.pdf',
        },
      },
    }),
  });
  renderWithQuery(wrap(MASTER, <TermsConfig />));
  await userEvent.click(
    await screen.findByRole('button', { name: /Usa i testi di Rotta \(versione 2026-12\)/ }),
  );
  expect(screen.getByLabelText('Versione')).toHaveValue('2026-12');
  expect(screen.getByLabelText('Accordo art. 28 GDPR (https)')).toHaveValue(
    'https://rotta.test/legale/accordo-art28-2026-12.pdf',
  );
});

test('the owner ends the contract with the company name, password and code; then can cancel', async () => {
  const server = mockServer({
    'GET /company/closure': [
      () => ({ status: 200, json: { requestedAt: null, scheduledFor: null } }),
      () => ({
        status: 200,
        json: { requestedAt: '2026-12-02T10:00:00.000Z', scheduledFor: '2027-01-31T10:00:00.000Z' },
      }),
    ],
    'POST /company/closure': () => ({
      status: 202,
      json: { scheduledFor: '2027-01-31T10:00:00.000Z' },
    }),
  });
  renderWithQuery(wrap(OWNER, <Closure />));
  const ask = await screen.findByRole('button', { name: /Chiedi la cessazione/ });
  expect(ask).toBeDisabled();
  await userEvent.type(
    screen.getByLabelText(/Scrivi il nome dell’azienda/),
    'Trasporti Esempio Srl',
  );
  await userEvent.type(screen.getByLabelText('Password attuale'), 'pw');
  await userEvent.type(screen.getByLabelText('Codice'), '123456');
  await userEvent.click(ask);
  expect(await screen.findByText(/saranno cancellati il/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Annulla la cessazione/ })).toBeInTheDocument();
  expect(server.calls.find((c) => c.key === 'POST /company/closure')?.body).toEqual({
    confirmName: 'Trasporti Esempio Srl',
    password: 'pw',
    totpCode: '123456',
  });
});
