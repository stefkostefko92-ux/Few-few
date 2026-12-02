import { BrowserRouter, Route, Routes } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { isUnauthorized } from '@/api/client';
import { useMe } from '@/api/queries';
import { I18nProvider, browserLocale } from '@/i18n/I18n';
import { useLiveEvents } from '@/lib/live';
import { Shell } from '@/app/Shell';
import { SessionProvider } from '@/app/session';
import { useTheme } from '@/app/theme';
import { Login } from '@/pages/Login';
import { Board } from '@/pages/Board';
import { Planning } from '@/pages/Planning';
import { Trips } from '@/pages/Trips';
import { TripDetailPage } from '@/pages/TripDetail';
import { TripEditor } from '@/pages/TripEditor';
import { Drivers } from '@/pages/Drivers';
import { Fleet } from '@/pages/Fleet';
import { Customers } from '@/pages/Customers';
import { Km } from '@/pages/Km';
import { Settings } from '@/pages/Settings';
import { Messages } from '@/pages/Messages';
import { Notice } from '@/ui/Page';

/** Без сесия → вход; със сесия → офисът на езика и с темата на потребителя (SPEC инв. 50). */
export function App() {
  const me = useMe();
  const qc = useQueryClient();
  const live = useLiveEvents(qc, me.isSuccess);
  useTheme(me.data?.prefs.theme ?? 'light');

  if (me.isPending) {
    return <div className="grid min-h-dvh place-items-center text-ink-3">Rotta</div>;
  }
  if (me.isError) {
    return (
      <I18nProvider locale={browserLocale()}>
        {isUnauthorized(me.error) ? (
          <Login />
        ) : (
          <div className="grid min-h-dvh place-items-center px-4">
            <Notice tone="error">Rotta: {String(me.error.message)}</Notice>
          </div>
        )}
      </I18nProvider>
    );
  }
  return (
    <I18nProvider locale={me.data.prefs.locale}>
      <SessionProvider me={me.data}>
        <BrowserRouter>
          <Routes>
            <Route element={<Shell live={live} />}>
              <Route index element={<Board />} />
              <Route path="piano" element={<Planning />} />
              <Route path="viaggi" element={<Trips />} />
              <Route path="viaggi/nuovo" element={<TripEditor />} />
              <Route path="viaggi/:id" element={<TripDetailPage />} />
              <Route path="viaggi/:id/modifica" element={<TripEditor />} />
              <Route path="autisti" element={<Drivers />} />
              <Route path="mezzi" element={<Fleet />} />
              <Route path="clienti" element={<Customers />} />
              <Route path="km" element={<Km />} />
              <Route path="messaggi" element={<Messages />} />
              <Route path="messaggi/:driverId" element={<Messages />} />
              <Route path="impostazioni" element={<Settings />} />
              <Route path="*" element={<Board />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </SessionProvider>
    </I18nProvider>
  );
}
