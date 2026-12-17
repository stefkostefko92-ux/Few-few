import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Members } from '@/settings/Members';
import { GpsEditor, GpsSummary } from '@/settings/Gps';
import type { Me, Profile } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const wrap = (me: Me, ui: React.ReactNode) => (
  <I18nProvider locale="it">
    <SessionProvider me={me}>{ui}</SessionProvider>
  </I18nProvider>
);

test('an admin gives only the roles below admin and never changes their own', async () => {
  mockServer({
    'GET /members': () => ({
      status: 200,
      json: {
        members: [
          {
            id: 'm1',
            role: 'ADMIN',
            user: { id: 'u1', name: 'Giulia Bianchi', email: 'g@x.it', active: true },
          },
          {
            id: 'm2',
            role: 'DISPATCHER',
            user: { id: 'u2', name: 'Paolo Neri', email: 'p@x.it', active: true },
          },
          {
            id: 'm3',
            role: 'OWNER',
            user: { id: 'u3', name: 'Anna Rossi', email: 'a@x.it', active: true },
          },
          {
            id: 'm4',
            role: 'DRIVER',
            user: { id: 'u4', name: 'Mario Rossi', email: 'm@x.it', active: true },
          },
        ],
      },
    }),
  });
  renderWithQuery(wrap({ ...(ME as Me), role: 'ADMIN' }, <Members />));
  const select = await screen.findByRole('combobox', { name: 'Ruolo — Paolo Neri' });
  const options = within(select)
    .getAllByRole('option')
    .map((o) => o.textContent);
  expect(options).toEqual(['Responsabile', 'Dispatcher', 'Sola lettura', 'Consulente del lavoro']);
  expect(
    screen.queryByRole('combobox', { name: 'Ruolo — Giulia Bianchi' }),
    'own role',
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('combobox', { name: 'Ruolo — Anna Rossi' }),
    'the owner',
  ).not.toBeInTheDocument();
  expect(screen.queryByText('Mario Rossi'), 'drivers live in Autisti').not.toBeInTheDocument();
});

test('the GPS rules ask for a reason below 300 s and go out with password and code', async () => {
  const { calls } = mockServer({
    'PUT /compliance-profile': () => ({ status: 401, json: { error: 'REAUTH_FAILED' } }),
  });
  const p: Profile = {
    active: true,
    legalBasis: 'INL_AUTHORIZATION',
    legalReference: 'INL-BO-1',
    legalDate: '2026-10-01T00:00:00.000Z',
    legalDocumentId: 'doc-1',
    samplingSeconds: 300,
    samplingJustification: null,
    retentionDays: 30,
    maxSessionHours: 14,
    liveViewRoles: ['MANAGER', 'DISPATCHER'],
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
  const user = userEvent.setup();
  renderWithQuery(
    wrap({ ...(ME as Me), role: 'OWNER' }, <GpsEditor p={p} onDone={() => undefined} />),
  );
  expect(screen.queryByLabelText(/Motivazione/)).not.toBeInTheDocument();
  const sampling = screen.getByLabelText('Una posizione ogni (secondi)');
  await user.clear(sampling);
  await user.type(sampling, '180');
  await user.type(screen.getByLabelText(/Motivazione/), 'Consegne con finestre di 15 minuti');
  await user.type(screen.getByLabelText('Password attuale'), 'la-mia-password');
  await user.type(screen.getByLabelText('Codice'), '123456');
  await user.click(screen.getByRole('button', { name: 'Salva le regole' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Password o codice di verifica non corretti.',
  );
  const sent = calls.find((c) => c.key === 'PUT /compliance-profile')?.body as Record<
    string,
    unknown
  >;
  expect(sent).toMatchObject({
    samplingSeconds: 180,
    samplingJustification: 'Consegne con finestre di 15 minuti',
    legalDocumentId: 'doc-1',
    password: 'la-mia-password',
    totpCode: '123456',
  });
});

const ROUTE_PROFILE: Profile = {
  active: true,
  legalBasis: 'UNION_AGREEMENT',
  legalReference: 'RSU-2026',
  legalDate: '2026-10-01T00:00:00.000Z',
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

test('83: the route rules — reasons, route with its clause, rebuilding only with the route', async () => {
  const { calls } = mockServer({
    'PUT /compliance-profile': [
      () => ({ status: 400, json: { error: 'ROUTE_CLAUSE_REQUIRED' } }),
      () => ({ status: 200, json: { profile: ROUTE_PROFILE } }),
    ],
  });
  const user = userEvent.setup();
  renderWithQuery(
    wrap(
      { ...(ME as Me), role: 'OWNER' },
      <GpsEditor p={ROUTE_PROFILE} onDone={() => undefined} />,
    ),
  );
  const rebuild = screen.getByLabelText(/Ricostruisci il percorso su strada/);
  expect(rebuild, 'rebuilding needs the route').toBeDisabled();
  expect(screen.queryByLabelText(/Clausola/)).not.toBeInTheDocument();

  await user.click(screen.getByLabelText('Reclamo di un cliente su una consegna'));
  await user.click(screen.getByLabelText("Mostra all'ufficio il percorso dei viaggi"));
  expect(rebuild).toBeEnabled();
  await user.click(rebuild);
  await user.type(screen.getByLabelText('Password attuale'), 'la-mia-password');
  await user.type(screen.getByLabelText('Codice'), '123456');
  await user.click(screen.getByRole('button', { name: 'Salva le regole' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/serve la clausola/);

  await user.type(screen.getByLabelText(/Clausola/), 'Accordo RSU 2026, art. 3');
  await user.click(screen.getByLabelText(/uso disciplinare/));
  await user.type(screen.getByLabelText('Password attuale'), 'la-mia-password');
  await user.type(screen.getByLabelText('Codice'), '654321');
  await user.click(screen.getByRole('button', { name: 'Salva le regole' }));
  expect(await screen.findByText(/Regole salvate/)).toBeInTheDocument();
  const sent = calls.filter((c) => c.key === 'PUT /compliance-profile').at(-1)?.body;
  expect(sent).toMatchObject({
    accessPurposes: ['OPERATIONS', 'CUSTOMER_CLAIM'],
    routeView: true,
    routeClause: 'Accordo RSU 2026, art. 3',
    routeReconstruction: true,
    disciplinaryUse: true,
  });

  await user.click(screen.getByLabelText("Mostra all'ufficio il percorso dei viaggi"));
  expect(rebuild, 'turning the route off turns rebuilding off').not.toBeChecked();
  expect(rebuild).toBeDisabled();
});

test('83: the summary says which reasons are allowed and whether the route is shown', () => {
  renderWithQuery(
    wrap(
      ME as Me,
      <GpsSummary
        p={{
          ...ROUTE_PROFILE,
          accessPurposes: ['OPERATIONS', 'SAFETY'],
          routeView: true,
          routeClause: 'Accordo RSU 2026, art. 3',
          routeReconstruction: true,
        }}
      />,
    ),
  );
  expect(
    screen.getByText(
      "Motivi ammessi: Organizzazione del servizio, Sicurezza dell'autista o emergenza.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Percorso dei viaggi visibile \(Accordo RSU 2026, art. 3\)/),
  ).toBeInTheDocument();
  expect(screen.getByText(/ricostruito su strada come stima/)).toBeInTheDocument();
  expect(screen.getByText(/Non utilizzabile a fini disciplinari/)).toBeInTheDocument();
});
