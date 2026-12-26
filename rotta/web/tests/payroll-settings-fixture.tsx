import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import type { Me } from '@/api/schemas';

/** Общото за тестовете на Impostazioni → Paghe (SPEC инв. 91–93): конфигурацията от сървъра и обвивката. */

export const BASE = {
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
    // Командировките (инв. 93): сървърът винаги връща и техните кодове.
    TRF_IT_1: 'TRF_IT_1',
    TRF_IT_2: 'TRF_IT_2',
    TRF_IT_3: 'TRF_IT_3',
    TRF_EST_1: 'TRF_EST_1',
    TRF_EST_2: 'TRF_EST_2',
    TRF_EST_3: 'TRF_EST_3',
    TRF_VER: 'TRF_VER',
  },
};
export const INFO = {
  infoContact: null,
  infoDpo: null,
  infoConsultant: null,
  infoNoticeUrl: null,
  attendanceDisciplinary: false,
};
export const CONFIG = {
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

export const wrap = (me: Me, ui: React.ReactNode) => (
  <I18nProvider locale="it">
    <SessionProvider me={me}>
      <MemoryRouter>{ui}</MemoryRouter>
    </SessionProvider>
  </I18nProvider>
);
