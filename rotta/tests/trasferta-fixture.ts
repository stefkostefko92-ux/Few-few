import assert from 'node:assert/strict';
import type {
  computeTrasferte,
  TrasfertaCorrectionInput,
  TrasfertaInput,
  TrasfertaStop,
} from '../src/domain/worktime/trasferta.js';
import { rome } from './worktime-fixture.js';

/** Общите помощници за тестовете на командировките (SPEC инв. 93). */

export const BASE = { city: 'Milano', postalCode: '20100', country: 'IT' };

export const stop = (
  at: string,
  city: string | null,
  country = 'IT',
  over: Partial<TrasfertaStop> = {},
): TrasfertaStop => ({
  tripId: 't1',
  at: rome(at),
  city,
  postalCode: null,
  country,
  kind: 'DELIVERY',
  ...over,
});

export const work = (date: string, from: string, to: string) => ({
  start: rome(`${date} ${from}`),
  end: rome(`${date} ${to}`),
});

export const input = (over: Partial<TrasfertaInput> = {}): TrasfertaInput => ({
  month: '2026-11',
  base: BASE,
  work: [],
  stops: [],
  corrections: [],
  ccnl: 'LOGISTICA_TRASPORTO_MERCI',
  companyRates: null,
  trasfertista: false,
  g1: false,
  since: '2026-01-01',
  ackedFrom: '2026-01-01',
  ...over,
});

/** Поправка, която не сменя нищо — тестът слага само полето, което го интересува. */
export const NO_FIX: Omit<TrasfertaCorrectionInput, 'date'> = {
  awayMin: null,
  abroadMin: null,
  overnight: null,
  excluded: false,
  mealProvided: false,
  lodgingProvided: false,
  mealAtBase: false,
};

export const dayOf = (days: ReturnType<typeof computeTrasferte>, date: string) => {
  const d = days.find((x) => x.date === date);
  assert.ok(d, `ден ${date}`);
  return d;
};
