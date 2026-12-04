import { afterEach, expect, test, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Settings } from '@/pages/Settings';
import { PayrollSettings } from '@/settings/Payroll';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Impostazioni → Paghe (SPEC инв. 91): включва само OWNER с версията на договора; параметрите — ADMIN. */

afterEach(() => vi.unstubAllGlobals());

const CONFIG = {
  config: {
    ccnl: 'LOGISTICA_TRASPORTO_MERCI',
    weeklyNormalMin: 2340,
    nightFromMin: 1320,
    nightToMin: 360,
    patronDay: null,
    useTacho: true,
    useApp: true,
    csvSeparator: ';',
    decimalComma: true,
    codes: {
      ORDINARY: 'ORDINARY',
      OVERTIME: 'OVERTIME',
      NIGHT: 'NIGHT',
      HOLIDAY: 'HOLIDAY',
      SUNDAY: 'SUNDAY',
      AVAILABLE: 'AVAILABLE',
    },
  },
  enabled: false,
  acceptedContractVersion: null,
  contractVersion: '2026-12.5',
  hoursInfoVersion: '2026-12.1',
};

const wrap = (me: Me, ui: React.ReactNode) => (
  <I18nProvider locale="it">
    <SessionProvider me={me}>
      <MemoryRouter>{ui}</MemoryRouter>
    </SessionProvider>
  </I18nProvider>
);

test('the owner turns Presenze on only by accepting the agreement version, with password and code', async () => {
  const { calls } = mockServer({
    'GET /payroll/config': () => ({ status: 200, json: CONFIG }),
    'POST /payroll/enable': [
      () => ({ status: 403, json: { error: 'REAUTH_FAILED' } }),
      () => ({ status: 200, json: { enabled: true, contractVersion: '2026-12.5' } }),
    ],
  });
  const user = userEvent.setup();
  renderWithQuery(wrap({ ...(ME as Me), role: 'OWNER' }, <PayrollSettings />));
  const enable = await screen.findByRole('button', { name: 'Attiva Presenze' });
  expect(screen.getByRole('link', { name: 'Leggi l’accordo (PDF)' })).toHaveAttribute(
    'href',
    '/legale/accordo-art28-2026-12.5.pdf',
  );
  await user.type(screen.getByLabelText(/^Password/), 'segreta-lunga-123');
  await user.type(screen.getByLabelText('Codice di verifica (TOTP)'), '123456');
  expect(enable, 'without accepting the version').toBeDisabled();
  await user.click(screen.getByRole('checkbox', { name: /Accetto la versione 2026-12\.5/ }));
  await user.click(enable);
  expect(await screen.findByText('Password o codice non corretti.')).toBeInTheDocument();
  await user.click(enable);
  await waitFor(() =>
    expect(calls.filter((c) => c.key === 'POST /payroll/enable')).toHaveLength(2),
  );
  expect(calls.filter((c) => c.key === 'POST /payroll/enable')[1]?.body).toEqual({
    acceptContractVersion: '2026-12.5',
    password: 'segreta-lunga-123',
    totpCode: '123456',
  });
});

test('the admin saves the CCNL parameters in minutes and cannot switch the module', async () => {
  const { calls } = mockServer({
    'GET /payroll/config': () => ({ status: 200, json: CONFIG }),
    'PUT /payroll/config': (body) => ({ status: 200, json: { config: body, enabled: false } }),
  });
  const user = userEvent.setup();
  renderWithQuery(wrap({ ...(ME as Me), role: 'ADMIN' }, <PayrollSettings />));
  const weekly = await screen.findByLabelText(/Ore ordinarie a settimana/);
  expect(weekly).toHaveValue('39');
  expect(screen.getByText('Solo il titolare può attivarlo o disattivarlo.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Attiva Presenze' })).toBeNull();

  await user.clear(weekly);
  await user.type(weekly, '40,5');
  await user.type(screen.getByLabelText(/Santo patrono/), '06-24');
  await user.clear(screen.getByLabelText(/Straordinarie/));
  await user.type(screen.getByLabelText(/Straordinarie/), 'STR01');
  await user.click(screen.getByRole('button', { name: 'Salva le impostazioni' }));
  await waitFor(() =>
    expect(calls.find((c) => c.key === 'PUT /payroll/config')?.body).toEqual({
      ...CONFIG.config,
      weeklyNormalMin: 2430,
      patronDay: '06-24',
      codes: { ...CONFIG.config.codes, OVERTIME: 'STR01' },
    }),
  );
  expect(await screen.findByText('Salvato.')).toBeInTheDocument();
});

test('the payroll consultant sees only appearance and password in Settings', () => {
  const { calls } = mockServer({});
  renderWithQuery(
    wrap({ ...(ME as Me), role: 'PAYROLL', payroll: { enabled: true } } as Me, <Settings />),
  );
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    'Aspetto',
    'Password',
  ]);
  expect(calls).toEqual([]);
});
