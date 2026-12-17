import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { todayIso } from '@/lib/format';
import { InvoiceDetail } from '@/pages/InvoiceDetail';
import { SdiInbox } from '@/pages/SdiInbox';
import type { Me } from '@/api/schemas';
import { ME, renderWithQuery } from './helpers';

/** Shared fixtures for the SdI web tests (SPEC inv. 106): modules, the key, attempts, received invoices. */

export const MANAGER = ME as Me;
export const ADMIN = { ...ME, role: 'ADMIN' } as Me;
export const OWNER = { ...ME, role: 'OWNER' } as Me;
export const SUPPORT = {
  ...ME,
  role: 'MANAGER',
  support: { includePositions: false, includeFiles: false },
} as Me;

const row = (module: string, enabled: boolean) => ({
  module,
  enabled,
  contractVersion: enabled ? '2026-12.6' : null,
  enabledAt: enabled ? '2026-12-06T09:00:00.000Z' : null,
});
export const sdiModules = (sdi: boolean, api = false) => ({
  contractVersion: '2026-12.6',
  modules: [row('API', api), row('SDI', sdi)],
});

export const LIVE = { mode: 'LIVE', last4: 'abcd', setAt: '2026-12-01T08:00:00.000Z' };
export const state = (account: object | null = LIVE, next = '00002') => ({
  enabled: true,
  account,
  nextProgressivo: next,
});

export const sub = (o: object = {}) => ({
  id: 's1',
  attempt: 1,
  mode: 'LIVE',
  fileName: 'IT01234567890_00001.xml',
  progressivo: '00001',
  status: 'QUEUED',
  identifier: null,
  sdiState: null,
  errors: null,
  error: null,
  tries: 0,
  nextAttemptAt: '2026-12-06T10:00:00.000Z',
  sentAt: null,
  outcomeAt: null,
  createdAt: '2026-12-06T09:59:00.000Z',
  ...o,
});

export const issued = (o: object = {}) => ({
  id: 'i1',
  status: 'ISSUED',
  number: '1/2026',
  issueDate: todayIso(),
  dueDate: null,
  paymentMethod: 'MP05',
  bollo: false,
  splitPayment: false,
  bolloSuggested: false,
  causale: null,
  taxableCents: 45_000,
  vatCents: 9_900,
  totalCents: 54_900,
  customer: { id: 'c1', name: 'Ceramiche Sassuolo S.p.A.' },
  fileName: 'IT01234567890_00001.xml',
  issuedAt: '2026-12-06T09:00:00Z',
  sentAt: null,
  paidAt: null,
  dueCents: 54_900,
  paidCents: 0,
  outstandingCents: 54_900,
  payments: [],
  warnings: [],
  lines: [
    {
      id: 'l1',
      seq: 1,
      tripId: 't1',
      description: 'Trasporto del 01/12/2026: Sassuolo → Modena',
      quantity: 1,
      unitPriceCents: 45_000,
      vatRate: 2200,
      natura: null,
      legalRef: null,
      regime: 'IVA22',
      fuelClass: null,
      fuel: null,
    },
  ],
  fuelPending: false,
  problems: [],
  ...o,
});

export const received = (o: object = {}) => ({
  id: 'r1',
  mode: 'LIVE',
  supplierName: 'Gasolio Nord Srl',
  supplierVat: 'IT07654321098',
  carrierId: null,
  documents: [{ number: 'A-17', date: '2026-12-01' }],
  fileName: 'IT07654321098_00A1B.xml',
  identifier: '12345678',
  dateSent: '2026-12-02T08:00:00.000Z',
  downloadedAt: null,
  ...o,
});

const at = (me: Me, path: string, el: ReactElement, pattern: string) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={pattern} element={el} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

export const invoicePage = (me: Me = MANAGER) =>
  at(me, '/fatture/i1', <InvoiceDetail />, '/fatture/:id');
export const inboxPage = (me: Me = MANAGER) =>
  at(me, '/fatture/ricevute', <SdiInbox />, '/fatture/ricevute');
