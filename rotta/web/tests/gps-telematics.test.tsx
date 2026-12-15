import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import type { Me, Profile } from '@/api/schemas';
import { I18nProvider } from '@/i18n/I18n';
import { GpsEditor, GpsSummary } from '@/settings/Gps';
import { teleRulesBody } from '@/settings/GpsTelematics';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Positions from the truck's device in the GPS rules (SPEC inv. 109). */

afterEach(() => vi.unstubAllGlobals());

const OWNER = { ...(ME as Me), role: 'OWNER' } as Me;
const wrap = (me: Me, ui: React.ReactNode) => (
  <I18nProvider locale="it">
    <SessionProvider me={me}>{ui}</SessionProvider>
  </I18nProvider>
);

const PROFILE: Profile = {
  active: true,
  legalBasis: 'UNION_AGREEMENT',
  legalReference: 'Accordo RSU 2026',
  legalDate: '2026-11-02',
  legalDocumentId: 'doc-1',
  samplingSeconds: 300,
  samplingJustification: null,
  retentionDays: 30,
  maxSessionHours: 14,
  liveViewRoles: ['DISPATCHER'],
  accessPurposes: ['OPERATIONS'],
  routeView: false,
  routeClause: null,
  routeReconstruction: false,
  disciplinaryUse: false,
  etaFromPositions: false,
  arrivalDetection: false,
  arrivalRadiusM: 300,
  positionUseClause: null,
  telematicsPositions: false,
  telematicsClause: null,
};

const modules = (tele: boolean) => ({
  status: 200,
  json: {
    contractVersion: '2026-12.6',
    modules: ['GPS_ETA', 'TELEMATICS'].map((module) => ({
      module,
      enabled: module === 'TELEMATICS' && tele,
      contractVersion: module === 'TELEMATICS' && tele ? '2026-12.6' : null,
      enabledAt: module === 'TELEMATICS' && tele ? '2026-12-06T09:00:00.000Z' : null,
    })),
  },
});
const FLAG = /Leggi le posizioni dal dispositivo del camion/;
const CLAUSE = /Clausola .* lettura dal dispositivo del camion/;

async function reauthAndSave(code: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Password attuale'), 'la-mia-password');
  await user.type(screen.getByLabelText('Codice'), code);
  await user.click(screen.getByRole('button', { name: 'Salva le regole' }));
}

test('109: with the module off the truck positions stay off and say why', async () => {
  mockServer({ 'GET /modules': () => modules(false) });
  renderWithQuery(wrap(OWNER, <GpsEditor p={PROFILE} onDone={() => undefined} />));
  expect(
    await screen.findByText(/Attiva prima il modulo «Telematica del veicolo»/),
  ).toBeInTheDocument();
  expect(screen.getByLabelText(FLAG)).toBeDisabled();
  expect(screen.queryByLabelText(CLAUSE)).not.toBeInTheDocument();
});

test('109: the flag goes out with its clause; a missing clause is explained', async () => {
  const { calls } = mockServer({
    'GET /modules': () => modules(true),
    'PUT /compliance-profile': [
      () => ({ status: 400, json: { error: 'TELEMATICS_CLAUSE_REQUIRED' } }),
      () => ({
        status: 200,
        json: {
          profile: { ...PROFILE, telematicsPositions: true, telematicsClause: 'Accordo, art. 6' },
        },
      }),
    ],
  });
  const user = userEvent.setup();
  renderWithQuery(wrap(OWNER, <GpsEditor p={PROFILE} onDone={() => undefined} />));
  const flag = await screen.findByLabelText(FLAG);
  await vi.waitFor(() => expect(flag).toBeEnabled());
  await user.click(flag);
  await reauthAndSave('123456');
  expect(await screen.findByRole('alert')).toHaveTextContent(/serve la clausola/);
  expect(calls.find((c) => c.key === 'PUT /compliance-profile')?.body).toMatchObject({
    telematicsPositions: true,
  });
  expect(calls.find((c) => c.key === 'PUT /compliance-profile')?.body).not.toHaveProperty(
    'telematicsClause',
  );

  await user.type(screen.getByLabelText(CLAUSE), 'Accordo, art. 6');
  await reauthAndSave('654321');
  expect(await screen.findByText(/Regole salvate/)).toBeInTheDocument();
  expect(calls.filter((c) => c.key === 'PUT /compliance-profile').at(-1)?.body).toMatchObject({
    telematicsPositions: true,
    telematicsClause: 'Accordo, art. 6',
  });
});

test('109: a module switched off meanwhile is named as the telematics module', async () => {
  mockServer({
    'GET /modules': [() => modules(true), () => modules(false)],
    'PUT /compliance-profile': () => ({ status: 409, json: { error: 'MODULE_OFF' } }),
  });
  renderWithQuery(
    wrap(
      OWNER,
      <GpsEditor
        p={{ ...PROFILE, telematicsPositions: true, telematicsClause: 'Accordo, art. 6' }}
        onDone={() => undefined}
      />,
    ),
  );
  await vi.waitFor(() => expect(screen.getByLabelText(FLAG)).toBeEnabled());
  await reauthAndSave('123456');
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Il modulo «Telematica del veicolo» non è attivo',
  );
});

test('109: without the flag the clause does not go out', () => {
  expect(teleRulesBody({ telematicsPositions: false, telematicsClause: 'Accordo' })).toEqual({
    telematicsPositions: false,
  });
  expect(teleRulesBody({ telematicsPositions: true, telematicsClause: '  Accordo  ' })).toEqual({
    telematicsPositions: true,
    telematicsClause: 'Accordo',
  });
});

test('109: the summary says whether positions come from the truck, with the clause', () => {
  renderWithQuery(
    wrap(
      ME as Me,
      <GpsSummary
        p={{ ...PROFILE, telematicsPositions: true, telematicsClause: 'Accordo, art. 6' }}
      />,
    ),
  );
  expect(screen.getByText(/Posizioni dal dispositivo del camion attive/)).toHaveTextContent(
    'Accordo, art. 6',
  );
});
