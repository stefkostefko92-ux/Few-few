import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import type { Me, Profile } from '@/api/schemas';
import type { BoardStop } from '@/api/trip-schemas';
import { StopDialog } from '@/board/StopDialog';
import { I18nProvider } from '@/i18n/I18n';
import { GpsEditor, GpsSummary } from '@/settings/Gps';
import { etaRulesBody } from '@/settings/GpsEta';
import { ME, mockServer, renderWithQuery } from './helpers';

/** ETA от позициите и пристигането в зоната в уеба (SPEC инв. 107). */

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

const modules = (on: boolean) => ({
  status: 200,
  json: {
    contractVersion: '2026-12.6',
    modules: [
      {
        module: 'GPS_ETA',
        enabled: on,
        contractVersion: on ? '2026-12.6' : null,
        enabledAt: on ? '2026-12-06T09:00:00.000Z' : null,
      },
    ],
  },
});

test('107: with the module off the two uses stay off and say why', async () => {
  mockServer({ 'GET /modules': () => modules(false) });
  renderWithQuery(wrap(OWNER, <GpsEditor p={PROFILE} onDone={() => undefined} />));
  expect(await screen.findByText(/Attiva prima il modulo «Arrivi stimati»/)).toBeInTheDocument();
  expect(screen.getByLabelText(/Calcola l'arrivo stimato/)).toBeDisabled();
  expect(screen.getByLabelText(/Segna quando il camion arriva vicino/)).toBeDisabled();
});

test('107: the clause and the radius go out with the two flags; the server refusal is explained', async () => {
  const { calls } = mockServer({
    'GET /modules': () => modules(true),
    'PUT /compliance-profile': [
      () => ({ status: 400, json: { error: 'ARRIVAL_NEEDS_VIEWERS' } }),
      () => ({
        status: 200,
        json: {
          profile: {
            ...PROFILE,
            etaFromPositions: true,
            arrivalDetection: true,
            arrivalRadiusM: 500,
            positionUseClause: 'Accordo RSU 2026, art. 5',
          },
        },
      }),
    ],
  });
  const user = userEvent.setup();
  renderWithQuery(wrap(OWNER, <GpsEditor p={PROFILE} onDone={() => undefined} />));
  const eta = await screen.findByLabelText(/Calcola l'arrivo stimato/);
  await vi.waitFor(() => expect(eta).toBeEnabled());
  expect(screen.queryByLabelText(/Clausola .* questi usi/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText(/Raggio della zona/)).not.toBeInTheDocument();
  await user.click(eta);
  await user.click(screen.getByLabelText(/Segna quando il camion arriva vicino/));
  const radius = screen.getByLabelText(/Raggio della zona/);
  await user.clear(radius);
  await user.type(radius, '500');
  await user.type(screen.getByLabelText(/Clausola .* questi usi/), 'Accordo RSU 2026, art. 5');
  await user.type(screen.getByLabelText('Password attuale'), 'la-mia-password');
  await user.type(screen.getByLabelText('Codice'), '123456');
  await user.click(screen.getByRole('button', { name: 'Salva le regole' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/ruoli che vedono le posizioni/);

  await user.type(screen.getByLabelText('Password attuale'), 'la-mia-password');
  await user.type(screen.getByLabelText('Codice'), '654321');
  await user.click(screen.getByRole('button', { name: 'Salva le regole' }));
  expect(await screen.findByText(/Regole salvate/)).toBeInTheDocument();
  const sent = calls.filter((c) => c.key === 'PUT /compliance-profile').at(-1)?.body;
  expect(sent).toMatchObject({
    etaFromPositions: true,
    arrivalDetection: true,
    arrivalRadiusM: 500,
    positionUseClause: 'Accordo RSU 2026, art. 5',
  });
});

test('107: without a flag the clause does not go out', async () => {
  const { calls } = mockServer({
    'GET /modules': () => modules(true),
    'PUT /compliance-profile': () => ({ status: 200, json: { profile: PROFILE } }),
  });
  const user = userEvent.setup();
  renderWithQuery(
    wrap(
      OWNER,
      <GpsEditor
        p={{ ...PROFILE, etaFromPositions: true, positionUseClause: 'Accordo RSU 2026, art. 5' }}
        onDone={() => undefined}
      />,
    ),
  );
  const eta = await screen.findByLabelText(/Calcola l'arrivo stimato/);
  await vi.waitFor(() => expect(eta).toBeEnabled());
  await user.click(eta);
  await user.type(screen.getByLabelText('Password attuale'), 'la-mia-password');
  await user.type(screen.getByLabelText('Codice'), '123456');
  await user.click(screen.getByRole('button', { name: 'Salva le regole' }));
  await screen.findByText(/Regole salvate/);
  const sent = calls.filter((c) => c.key === 'PUT /compliance-profile').at(-1)?.body as Record<
    string,
    unknown
  >;
  expect(sent.etaFromPositions).toBe(false);
  expect(sent.arrivalDetection).toBe(false);
  expect(sent).not.toHaveProperty('positionUseClause');
});

test('107: the radius goes out as typed, so the server refuses a wrong one', () => {
  const rules = {
    etaFromPositions: false,
    arrivalDetection: true,
    arrivalRadiusM: '50',
    positionUseClause: 'Accordo RSU 2026, art. 5',
  };
  expect(etaRulesBody(rules).arrivalRadiusM).toBe(50);
  expect(etaRulesBody({ ...rules, arrivalRadiusM: '' }).arrivalRadiusM).toBe(0);
  expect(etaRulesBody({ ...rules, arrivalRadiusM: '350' }).arrivalRadiusM).toBe(350);
});

test('107: the summary says what is on, with the clause and the radius', () => {
  renderWithQuery(
    wrap(
      ME as Me,
      <GpsSummary
        p={{
          ...PROFILE,
          etaFromPositions: true,
          arrivalDetection: true,
          arrivalRadiusM: 250,
          positionUseClause: 'Accordo RSU 2026, art. 5',
        }}
      />,
    ),
  );
  expect(screen.getByText(/Arrivo stimato dalle posizioni attivo/)).toHaveTextContent(
    'Accordo RSU 2026, art. 5',
  );
  expect(screen.getByText(/Arrivo in zona entro 250 m/)).toBeInTheDocument();
});

const stop = (over: Partial<BoardStop> = {}): BoardStop => ({
  id: 's1',
  seq: 2,
  kind: 'DELIVERY',
  name: 'Brighi Infissi',
  city: 'Forlì',
  province: 'FC',
  status: 'PENDING',
  windowFrom: null,
  windowTo: null,
  requiredAt: null,
  completedAt: null,
  outcomeCode: null,
  expectedCents: null,
  collectedCents: null,
  parcels: { total: 0, scanned: 0 },
  proofs: 0,
  delay: null,
  ...over,
});

test('107: the stop shows the estimate and, for who sees positions, the arrival in the zone', () => {
  const dialog = (s: BoardStop) =>
    renderWithQuery(
      <MemoryRouter>
        {wrap(
          ME as Me,
          <StopDialog stop={s} tripId="t1" now={Date.now()} onClose={() => undefined} />,
        )}
      </MemoryRouter>,
    );
  const { unmount } = dialog(
    stop({ eta: '2026-12-10T09:15:00.000Z', nearAt: '2026-12-10T09:02:00.000Z' }),
  );
  expect(screen.getByText(/Arrivo stimato/)).toBeInTheDocument();
  expect(screen.getByText('In zona (indicativo)')).toBeInTheDocument();
  unmount();
  dialog(stop({ eta: null }));
  expect(screen.queryByText(/Arrivo stimato/)).not.toBeInTheDocument();
  expect(screen.queryByText('In zona (indicativo)')).not.toBeInTheDocument();
});
