import { afterEach, expect, test, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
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

const BASE = {
  ccnl: 'LOGISTICA_TRASPORTO_MERCI',
  weeklyNormalMin: 2340,
  nightFromMin: 1320,
  nightToMin: 360,
  patronDay: null,
  useTacho: true,
  useApp: true,
  workDaysPerWeek: 5,
  csvSeparator: ';',
  decimalComma: true,
  codes: {
    ORDINARY: 'ORDINARY',
    OVERTIME: 'OVERTIME',
    NIGHT: 'NIGHT',
    HOLIDAY: 'HOLIDAY',
    SUNDAY: 'SUNDAY',
    AVAILABLE: 'AVAILABLE',
    FERIE: 'FERIE',
    PERMESSO: 'PERMESSO',
    EX_FESTIVITA: 'EX_FEST',
    MALATTIA: 'MALATTIA',
    INFORTUNIO: 'INFORTUNIO',
    CONGEDO: 'CONGEDO',
    ALTRO: 'ALTRO',
  },
};
const INFO = {
  infoContact: null,
  infoDpo: null,
  infoConsultant: null,
  infoNoticeUrl: null,
  attendanceDisciplinary: false,
};
const CONFIG = {
  config: { ...BASE, ...INFO },
  enabled: false,
  acceptedContractVersion: null,
  contractVersion: '2026-12.5',
  hoursInfoVersion: '2026-12:0a1b2c3d',
  info: {
    version: '2026-12:0a1b2c3d',
    controller: 'Trasporti Rossi S.r.l.',
    address: 'Via Emilia 1, 40100 Bologna (BO)',
    contact: 'trasporti@pec.test',
    dpo: null,
    consultant: null,
    sources: { app: true, tacho: true },
    disciplinary: false,
    disciplinarySince: null,
    retentionYears: 5,
    noticeUrl: null,
  },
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
  // Absences come after Presenze: nothing to switch on while it is off.
  expect(screen.queryByRole('button', { name: 'Attiva le assenze' })).toBeNull();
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
    // Without the notice fields: the server keeps them, the two forms never overwrite each other.
    expect(calls.find((c) => c.key === 'PUT /payroll/config')?.body).toEqual({
      ...BASE,
      weeklyNormalMin: 2430,
      patronDay: '06-24',
      codes: { ...BASE.codes, OVERTIME: 'STR01' },
    }),
  );
  expect(await screen.findByText('Salvato.')).toBeInTheDocument();
});

test('the admin fills in the drivers’ notice and sees exactly what the driver reads', async () => {
  const { calls } = mockServer({
    'GET /payroll/config': () => ({ status: 200, json: CONFIG }),
    'PUT /payroll/config': (body) => ({ status: 200, json: { config: body, enabled: false } }),
  });
  const user = userEvent.setup();
  renderWithQuery(wrap({ ...(ME as Me), role: 'ADMIN' }, <PayrollSettings />));
  expect(await screen.findByText('Trasporti Rossi S.r.l.')).toBeInTheDocument();
  expect(screen.getByText('5 anni dalla fine del mese')).toBeInTheDocument();
  expect(screen.getByText('Versione 2026-12:0a1b2c3d')).toBeInTheDocument();
  expect(screen.getByText('App e tachigrafo')).toBeInTheDocument();
  const save = screen.getByRole('button', { name: 'Salva l’informativa' });
  await user.type(screen.getByLabelText(/Link all’informativa completa/), 'http://x.test');
  expect(save, 'only https').toBeDisabled();
  await user.clear(screen.getByLabelText(/Link all’informativa completa/));
  await user.type(screen.getByLabelText(/Consulente del lavoro \(nome/), 'Studio Bianchi');
  await user.click(screen.getByRole('checkbox', { name: /anche a fini disciplinari/ }));
  expect(save, 'disciplinary use needs the full notice').toBeDisabled();
  expect(
    screen.getByText('Per l’uso disciplinare serve il link all’informativa completa.'),
  ).toBeInTheDocument();
  await user.type(
    screen.getByLabelText(/Link all’informativa completa/),
    'https://rossi.test/informativa',
  );
  await user.click(save);
  await waitFor(() =>
    expect(calls.find((c) => c.key === 'PUT /payroll/config')?.body).toEqual({
      ...BASE,
      ...INFO,
      infoConsultant: 'Studio Bianchi',
      infoNoticeUrl: 'https://rossi.test/informativa',
      attendanceDisciplinary: true,
    }),
  );
  expect(
    await screen.findByText('Salvata: gli autisti la confermano prima del prossimo turno.'),
  ).toBeInTheDocument();
});

test('the disciplinary use shows the day it applies from; without a contact the office is told', async () => {
  const since = {
    ...CONFIG,
    config: {
      ...CONFIG.config,
      infoNoticeUrl: 'https://rossi.test/informativa',
      attendanceDisciplinary: true,
      attendanceDisciplinarySince: '2026-12-01T09:00:00.000Z',
    },
    info: {
      ...CONFIG.info,
      sources: { app: false, tacho: true },
      disciplinary: true,
      disciplinarySince: '2026-12-01',
    },
  };
  mockServer({ 'GET /payroll/config': () => ({ status: 200, json: since }) });
  const { unmount } = renderWithQuery(wrap({ ...(ME as Me), role: 'ADMIN' }, <PayrollSettings />));
  expect(await screen.findByText('Sì, per i dati dal 01/12/2026')).toBeInTheDocument();
  expect(screen.getByText('Tachigrafo')).toBeInTheDocument();
  unmount();
  vi.unstubAllGlobals();

  mockServer({
    'GET /payroll/config': () => ({
      status: 200,
      json: { ...CONFIG, enabled: true, hoursInfoVersion: null, info: null },
    }),
    'PUT /payroll/config': () => ({ status: 409, json: { error: 'INFO_CONTACT_MISSING' } }),
  });
  const user = userEvent.setup();
  renderWithQuery(wrap({ ...(ME as Me), role: 'ADMIN' }, <PayrollSettings />));
  expect(
    await screen.findByText(
      'Manca un contatto per i diritti degli autisti: inserisci il contatto privacy o la PEC o l’e-mail dell’azienda. Fino ad allora l’app non mostra le ore e non accetta timbrature.',
    ),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Salva l’informativa' }));
  expect(
    await screen.findByText(
      'Serve un contatto per i diritti degli autisti finché Presenze è attivo.',
    ),
  ).toBeInTheDocument();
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

test('92: absences are switched on apart, only with Presenze on; the admin sets work days and codes', async () => {
  const { calls } = mockServer({
    'GET /payroll/config': () => ({ status: 200, json: { ...CONFIG, enabled: true } }),
    'POST /payroll/absences/enable': () => ({ status: 200, json: { enabled: true } }),
    'PUT /payroll/config': (body) => ({ status: 200, json: { config: body, enabled: true } }),
  });
  const user = userEvent.setup();
  const owner = renderWithQuery(wrap({ ...(ME as Me), role: 'OWNER' }, <PayrollSettings />));
  const box = (await screen.findByRole('heading', { name: 'Assenze' })).parentElement!;
  await user.type(within(box).getByLabelText(/^Password/), 'segreta-lunga-123');
  await user.click(within(box).getByRole('checkbox', { name: /Accetto la versione 2026-12\.5/ }));
  await user.click(within(box).getByRole('button', { name: 'Attiva le assenze' }));
  await waitFor(() =>
    expect(calls.find((c) => c.key === 'POST /payroll/absences/enable')?.body).toEqual({
      acceptContractVersion: '2026-12.5',
      password: 'segreta-lunga-123',
    }),
  );
  owner.unmount();

  renderWithQuery(wrap({ ...(ME as Me), role: 'ADMIN' }, <PayrollSettings />));
  await user.selectOptions(
    await screen.findByLabelText('Giorni lavorativi a settimana'),
    '6 (lunedì–sabato)',
  );
  const ferie = screen.getByLabelText(/^Ferie/);
  expect(screen.getByLabelText(/^Ex festività/)).toHaveValue('EX_FEST');
  await user.clear(ferie);
  await user.type(ferie, 'FER');
  await user.click(screen.getByRole('button', { name: 'Salva le impostazioni' }));
  await waitFor(() =>
    expect(calls.find((c) => c.key === 'PUT /payroll/config')?.body).toEqual({
      ...BASE,
      workDaysPerWeek: 6,
      codes: { ...BASE.codes, FERIE: 'FER' },
    }),
  );
});
