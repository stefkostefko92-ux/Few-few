import { lazy, Suspense, type ComponentType } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { isUnauthorized } from '@/api/client';
import { useMe } from '@/api/queries';
import { EntryI18n, I18nProvider } from '@/i18n/I18n';
import { useLiveEvents } from '@/lib/live';
import { Shell } from '@/app/Shell';
import { PageBoundary } from '@/app/PageBoundary';
import { isPayroll, SessionProvider } from '@/app/session';
import { useTheme } from '@/app/theme';
import { Login } from '@/pages/Login';
import { Board } from '@/pages/Board';
import { Notice } from '@/ui/Page';

/** Страница в свой файл: тегли се при първото отваряне (Suspense е в `Shell`), таблото остава в основния. */
function page<K extends string, M extends Record<K, ComponentType>>(
  load: () => Promise<M>,
  name: K,
) {
  return lazy(async () => ({ default: (await load())[name] }));
}

const Planning = page(() => import('@/pages/Planning'), 'Planning');
const Trips = page(() => import('@/pages/Trips'), 'Trips');
const Commesse = page(() => import('@/pages/Commesse'), 'Commesse');
const CommessaEditor = page(() => import('@/commesse/CommessaEditor'), 'CommessaEditor');
const TripDetailPage = page(() => import('@/pages/TripDetail'), 'TripDetailPage');
const TripEditor = page(() => import('@/pages/TripEditor'), 'TripEditor');
const Drivers = page(() => import('@/pages/Drivers'), 'Drivers');
const Fleet = page(() => import('@/pages/Fleet'), 'Fleet');
const Customers = page(() => import('@/pages/Customers'), 'Customers');
const Km = page(() => import('@/pages/Km'), 'Km');
const Settings = page(() => import('@/pages/Settings'), 'Settings');
const Messages = page(() => import('@/pages/Messages'), 'Messages');
const Deadlines = page(() => import('@/pages/Deadlines'), 'Deadlines');
const Maintenance = page(() => import('@/pages/Maintenance'), 'Maintenance');
const Carriers = page(() => import('@/pages/Carriers'), 'Carriers');
const Tariffs = page(() => import('@/pages/Tariffs'), 'Tariffs');
const Pallets = page(() => import('@/pages/Pallets'), 'Pallets');
const FuelToll = page(() => import('@/pages/FuelToll'), 'FuelToll');
const Integrations = page(() => import('@/pages/Integrations'), 'Integrations');
const Tacho = page(() => import('@/pages/Tacho'), 'Tacho');
const Invoices = page(() => import('@/pages/Invoices'), 'Invoices');
const InvoiceDetail = page(() => import('@/pages/InvoiceDetail'), 'InvoiceDetail');
const SdiInbox = page(() => import('@/pages/SdiInbox'), 'SdiInbox');
const Margins = page(() => import('@/pages/Margins'), 'Margins');
const MapPage = page(() => import('@/pages/MapPage'), 'MapPage');
const Reports = page(() => import('@/pages/Reports'), 'Reports');
const Presenze = page(() => import('@/pages/Presenze'), 'Presenze');
// Само за платформения админ и за поканата: обикновеният офис не тегли този код.
const Master = page(() => import('@/pages/Master'), 'Master');
const Subscription = page(() => import('@/pages/Subscription'), 'Subscription');
const InvitePage = lazy(() => import('@/pages/Invite').then((m) => ({ default: m.InvitePage })));
const Loading = () => <div className="grid min-h-dvh place-items-center text-ink-3">Rotta</div>;

/** Поканата за собственика (SPEC инв. 65) е без сесия — преди всичко друго. */
const INVITE = /^\/invito\/([A-Za-z0-9_-]{20,100})$/;

export function App() {
  const invite = INVITE.exec(window.location.pathname);
  if (invite) {
    return (
      <EntryI18n>
        <PageBoundary resetKey="invite">
          <Suspense fallback={<Loading />}>
            <InvitePage token={invite[1]!} />
          </Suspense>
        </PageBoundary>
      </EntryI18n>
    );
  }
  return <Office />;
}

/** Без сесия → вход; със сесия → офисът на езика и с темата на потребителя (SPEC инв. 50). */
function Office() {
  const me = useMe();
  const qc = useQueryClient();
  // Събитията на живо са на фирмата: платформеният админ без фирма няма поток (SPEC инв. 47, 63), консултантът
  // по заплатите — също (SPEC инв. 91).
  const live = useLiveEvents(qc, me.isSuccess && Boolean(me.data?.company) && !isPayroll(me.data));
  useTheme(me.data?.prefs.theme ?? 'light');

  if (me.isPending) {
    return <div className="grid min-h-dvh place-items-center text-ink-3">Rotta</div>;
  }
  if (me.isError) {
    return (
      <EntryI18n>
        {isUnauthorized(me.error) ? (
          <Login />
        ) : (
          <div className="grid min-h-dvh place-items-center px-4">
            <Notice tone="error">Rotta: {String(me.error.message)}</Notice>
          </div>
        )}
      </EntryI18n>
    );
  }
  const home = !me.data.company ? (
    <Navigate to="/master" replace />
  ) : isPayroll(me.data) ? (
    <Navigate to="/presenze" replace />
  ) : (
    <Board />
  );
  return (
    <I18nProvider locale={me.data.prefs.locale}>
      <SessionProvider me={me.data}>
        <BrowserRouter>
          <Routes>
            <Route element={<Shell live={live} />}>
              {/* Платформеният админ без фирма отива направо в мастър панела; консултантът — в Presenze. */}
              <Route index element={home} />
              {/* От публичната страница „Accedi“ (SPEC инв. 76): след входа — таблото. */}
              <Route path="accedi" element={<Navigate to="/" replace />} />
              <Route path="master" element={<Master />} />
              <Route path="piano" element={<Planning />} />
              <Route path="commesse" element={<Commesse />} />
              <Route path="commesse/nuova" element={<CommessaEditor />} />
              <Route path="commesse/:id" element={<CommessaEditor />} />
              <Route path="viaggi" element={<Trips />} />
              <Route path="viaggi/nuovo" element={<TripEditor />} />
              <Route path="viaggi/:id" element={<TripDetailPage />} />
              <Route path="viaggi/:id/modifica" element={<TripEditor />} />
              <Route path="autisti" element={<Drivers />} />
              <Route path="mezzi" element={<Fleet />} />
              <Route path="clienti" element={<Customers />} />
              <Route path="km" element={<Km />} />
              <Route path="scadenze" element={<Deadlines />} />
              <Route path="manutenzione" element={<Maintenance />} />
              <Route path="tachigrafo" element={<Tacho />} />
              <Route path="fatture" element={<Invoices />} />
              <Route path="fatture/ricevute" element={<SdiInbox />} />
              <Route path="fatture/:id" element={<InvoiceDetail />} />
              <Route path="margini" element={<Margins />} />
              <Route path="subvettori" element={<Carriers />} />
              <Route path="tariffe" element={<Tariffs />} />
              <Route path="pallet" element={<Pallets />} />
              <Route path="carburante" element={<FuelToll />} />
              <Route path="integrazioni" element={<Integrations />} />
              <Route path="mappa" element={<MapPage />} />
              <Route path="messaggi" element={<Messages />} />
              <Route path="messaggi/:driverId" element={<Messages />} />
              <Route path="segnalazioni" element={<Reports />} />
              <Route path="presenze" element={<Presenze />} />
              <Route path="impostazioni" element={<Settings />} />
              <Route path="abbonamento" element={<Subscription />} />
              <Route path="*" element={home} />
            </Route>
          </Routes>
        </BrowserRouter>
      </SessionProvider>
    </I18nProvider>
  );
}
