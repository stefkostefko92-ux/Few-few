import { MemoryRouter, Route, Routes } from 'react-router';
import type { ReactNode } from 'react';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import type { Me } from '@/api/schemas';
import { ME, renderWithQuery } from './helpers';

/** Общото за уеб тестовете на дела на горивото (SPEC инв. 90): страница в сесия, език и маршрут „/fatture/i1“. */

export const wrap = (ui: ReactNode, me: Me = ME as Me) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter initialEntries={['/fatture/i1']}>
          <Routes>
            <Route path="/fatture/:id" element={ui} />
            <Route path="*" element={ui} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );
