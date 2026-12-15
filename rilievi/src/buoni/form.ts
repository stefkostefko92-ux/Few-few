import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { firmaDalForm, type Firma } from '../interventi/firma.js';
import { giornoValido } from '../master/tempo.js';
import {
  ERROR_CODES,
  textParser,
  yesNoParser,
  type FieldErrorCode,
} from '../schede/field-parsers.js';
import { postoLavoro, postoVerifica, tipoPosto } from './posti.js';
import {
  ID_RIGA,
  isEsito,
  isStato,
  MAX,
  MAX_INDICE,
  MAX_LAVORI,
  MAX_MATERIALI,
  PARTI,
  VERIFICHE,
  type Esito,
  type Parte,
  type Stato,
  type VerificaKey,
} from './voci.js';

/**
 * Формата на „Buono di lavoro“ (voci.ts): всичко от външния свят минава оттук (zod). Датите остават низове
 * `YYYY-MM-DD` (същите в отпечатъка на подписите и в JSON-а на редовете), часовете — `HH:MM`.
 *
 * Имената във формата: общите полета по името на колоната; работата — `lav-<i>-id|parte|descrizione|stato|data|
 * firma`; материалите — `mat-<i>-descrizione|quantita|fornitore` (i — мястото във формата, не номерът на реда);
 * проверката — `ver-<ключ>-esito|data|firma`; „Togli la firma“ — бутонът `togli` със стойност мястото на подписа
 * (`l-<id>`, `v-<ключ>`). Подписите долу не са тук — слагат се на страницата на листа (routes/buoni-firme.ts).
 */

export interface Lavoro {
  id: string;
  parte: Parte | null;
  descrizione: string;
  stato: Stato | null;
  data: string | null;
}

export interface Materiale {
  descrizione: string;
  quantita: string | null;
  fornitore: string | null;
}

export interface Verifica {
  esito: Esito | null;
  data: string | null;
}

export interface BuonoData {
  numero: string | null;
  committente: string | null;
  indirizzo: string | null;
  matricola: string | null;
  riferimento: string | null;
  responsabile: string | null;
  inizioPrevisto: string | null;
  finePrevista: string | null;
  lavori: Lavoro[];
  materiali: Materiale[];
  verifiche: Record<VerificaKey, Verifica>;
  pos: boolean | null;
  sicurezza: string | null;
  interruzioni: string | null;
  inizioLavori: string | null;
  inizioOra: string | null;
  fineLavori: string | null;
  fineOra: string | null;
  tecnici: string | null;
  note: string | null;
}

/** Грешките на формата: кодовете на картата (`scheda.error.<код>`) и тези на подписите (`buoni.errore.<код>`). */
export type CodiceErrore = FieldErrorCode | 'modificata' | 'uguale' | 'ripetuta' | 'tolta';
export type ErroriBuono = Partial<Record<string, CodiceErrore>>;

/** Подписите, пратени със записа: новите (мястото → щрихите) и махнатите. */
export interface FirmeRichieste {
  nuove: Map<string, Firma>;
  togli: Set<string>;
}

export type EsitoForm =
  | { ok: true; data: BuonoData; firme: FirmeRichieste; campi: Map<string, string> }
  | { ok: false; errors: ErroriBuono };

const testo = (max: number, kind: 'text' | 'textarea' = 'text') =>
  textParser({ kind, maxLength: max });

const headSchema = z.object({
  numero: testo(MAX.numero),
  committente: testo(MAX.committente),
  indirizzo: testo(MAX.indirizzo),
  matricola: testo(MAX.matricola),
  riferimento: testo(MAX.riferimento),
  responsabile: testo(MAX.responsabile),
  pos: yesNoParser(),
  sicurezza: testo(MAX.sicurezza, 'textarea'),
  interruzioni: testo(MAX.interruzioni, 'textarea'),
  tecnici: testo(MAX.tecnici),
  note: testo(MAX.note, 'textarea'),
});
export const HEAD_KEYS = Object.keys(headSchema.shape) as Array<keyof typeof headSchema.shape>;
export const DATE_KEYS = ['inizioPrevisto', 'finePrevista', 'inizioLavori', 'fineLavori'] as const;
export const ORE_KEYS = ['inizioOra', 'fineOra'] as const;
export const CAMPI_LAVORO = ['id', 'parte', 'descrizione', 'stato', 'data', 'firma'] as const;
export const CAMPI_MATERIALE = ['descrizione', 'quantita', 'fornitore'] as const;

type Letto<T> = { ok: true; value: T } | { ok: false; code: FieldErrorCode };

/** Денят по избор: празно — null; иначе истински ден между 1950 и 2099. */
function giorno(raw: unknown): Letto<string | null> {
  if (raw === undefined || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, code: 'invalid' };
  const value = raw.trim();
  if (value === '') return { ok: true, value: null };
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    giornoValido(value) &&
    value >= '1950-01-01' &&
    value <= '2099-12-31';
  return valid ? { ok: true, value } : { ok: false, code: 'invalidDate' };
}

/** Часът по избор: `HH:MM` (както `<input type="time">`). */
function ora(raw: unknown): Letto<string | null> {
  if (raw === undefined || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, code: 'invalid' };
  const value = raw.trim();
  if (value === '') return { ok: true, value: null };
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? { ok: true, value }
    : { ok: false, code: 'invalid' };
}

/** Избор по избор от списък: празно — null, непознато — `option`. */
function scelta<T extends string>(raw: unknown, isT: (v: unknown) => v is T): Letto<T | null> {
  if (raw === undefined || raw === '') return { ok: true, value: null };
  return isT(raw) ? { ok: true, value: raw } : { ok: false, code: 'option' };
}
const isParte = (v: unknown): v is Parte => typeof v === 'string' && PARTI.some((p) => p === v);

/** Текст по избор на един ред/бележка: грешката — `tooLong` или `invalid`. */
function campoTesto(raw: unknown, max: number, kind: 'text' | 'textarea' = 'text') {
  const parsed = testo(max, kind).safeParse(raw ?? '');
  if (parsed.success) return { ok: true as const, value: parsed.data };
  return {
    ok: false as const,
    code: (parsed.error.issues[0]?.message === 'tooLong' ? 'tooLong' : 'invalid') as FieldErrorCode,
  };
}

/** Нов постоянен id на ред. */
export const nuovoIdRiga = (): string => randomBytes(4).toString('hex');

const vuoto = (value: unknown) =>
  value === undefined || (typeof value === 'string' && value.trim() === '');

/**
 * Пратеното от формата. `nuovoId` дава id-то на новите редове (в теста — предвидимо). Връща и картата
 * „място на подписа → име на полето във формата“ (`campi`), за да стоят грешките на подписите до реда си.
 */
export function parseBuono(body: unknown, nuovoId: () => string = nuovoIdRiga): EsitoForm {
  const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const errors: ErroriBuono = {};
  const campi = new Map<string, string>();
  const nuove = new Map<string, Firma>();

  const head = headSchema.safeParse(Object.fromEntries(HEAD_KEYS.map((key) => [key, raw[key]])));
  if (!head.success) {
    for (const issue of head.error.issues) {
      const key = String(issue.path[0] ?? 'note');
      if (!errors[key])
        errors[key] = (
          ERROR_CODES.has(issue.message) ? issue.message : 'invalid'
        ) as FieldErrorCode;
    }
  }
  const giorni: Partial<Record<(typeof DATE_KEYS)[number], string | null>> = {};
  for (const key of DATE_KEYS) {
    const parsed = giorno(raw[key]);
    if (parsed.ok) giorni[key] = parsed.value;
    else errors[key] = parsed.code;
  }
  const ore: Partial<Record<(typeof ORE_KEYS)[number], string | null>> = {};
  for (const key of ORE_KEYS) {
    const parsed = ora(raw[key]);
    if (parsed.ok) ore[key] = parsed.value;
    else errors[key] = parsed.code;
  }
  // Часът е на деня до него: без деня не казва нищо.
  if (ore.inizioOra && giorni.inizioLavori === null && !errors.inizioLavori)
    errors.inizioLavori = 'required';
  if (ore.fineOra && giorni.fineLavori === null && !errors.fineLavori)
    errors.fineLavori = 'required';
  // Краят не е преди началото — предвиденият и истинският (с часа, ако го има и при двата).
  if (giorni.inizioPrevisto && giorni.finePrevista && giorni.finePrevista < giorni.inizioPrevisto)
    errors.finePrevista ??= 'range';
  if (giorni.inizioLavori && giorni.fineLavori) {
    const prima = `${giorni.inizioLavori}T${ore.inizioOra ?? '00:00'}`;
    const dopo = `${giorni.fineLavori}T${ore.fineOra ?? '23:59'}`;
    if (dopo < prima) errors.fineLavori ??= 'range';
  }

  // Работата: по мястото във формата; празният ред (нищо писано, без подпис) не е ред.
  const lavori: Lavoro[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < MAX_INDICE; i += 1) {
    const p = `lav-${i}-`;
    if (CAMPI_LAVORO.filter((k) => k !== 'id').every((k) => vuoto(raw[p + k]))) continue;
    const descr = campoTesto(raw[`${p}descrizione`], MAX.descrizione, 'textarea');
    const parte = scelta(raw[`${p}parte`], isParte);
    const stato = scelta(raw[`${p}stato`], isStato);
    const d = giorno(raw[`${p}data`]);
    if (!descr.ok) errors[`${p}descrizione`] = descr.code;
    else if (descr.value === null) errors[`${p}descrizione`] = 'required';
    if (!parte.ok) errors[`${p}parte`] = parte.code;
    if (!stato.ok) errors[`${p}stato`] = stato.code;
    if (!d.ok) errors[`${p}data`] = d.code;
    const idRaw = raw[`${p}id`];
    let id =
      typeof idRaw === 'string' && ID_RIGA.test(idRaw) && !ids.has(idRaw) ? idRaw : nuovoId();
    while (ids.has(id)) id = nuovoId();
    ids.add(id);
    campi.set(postoLavoro(id), `${p}firma`);
    const firma = firmaDalForm(raw[`${p}firma`]);
    if (!firma.ok) errors[`${p}firma`] = 'invalid';
    else if (firma.firma) {
      // Подписът на реда е за докъде е стигнала работата: без състояние няма какво да се подпише.
      if (stato.ok && stato.value === null) errors[`${p}stato`] = 'required';
      nuove.set(postoLavoro(id), firma.firma);
    }
    lavori.push({
      id,
      parte: parte.ok ? parte.value : null,
      descrizione: descr.ok ? (descr.value ?? '') : '',
      stato: stato.ok ? stato.value : null,
      data: d.ok ? d.value : null,
    });
  }
  if (lavori.length > MAX_LAVORI) errors.lavori = 'range';

  // Материалите: празният ред не е ред; описанието е задължително.
  const materiali: Materiale[] = [];
  for (let i = 0; i < MAX_INDICE; i += 1) {
    const p = `mat-${i}-`;
    if (CAMPI_MATERIALE.every((k) => vuoto(raw[p + k]))) continue;
    const descr = campoTesto(raw[`${p}descrizione`], MAX.materiale);
    const quantita = campoTesto(raw[`${p}quantita`], MAX.quantita);
    const fornitore = campoTesto(raw[`${p}fornitore`], MAX.fornitore);
    if (!descr.ok) errors[`${p}descrizione`] = descr.code;
    else if (descr.value === null) errors[`${p}descrizione`] = 'required';
    if (!quantita.ok) errors[`${p}quantita`] = quantita.code;
    if (!fornitore.ok) errors[`${p}fornitore`] = fornitore.code;
    materiali.push({
      descrizione: descr.ok ? (descr.value ?? '') : '',
      quantita: quantita.ok ? quantita.value : null,
      fornitore: fornitore.ok ? fornitore.value : null,
    });
  }
  if (materiali.length > MAX_MATERIALI) errors.materiali = 'range';

  const verifiche = {} as Record<VerificaKey, Verifica>;
  for (const key of VERIFICHE) {
    const p = `ver-${key}-`;
    const e = scelta(raw[`${p}esito`], isEsito);
    const d = giorno(raw[`${p}data`]);
    if (!e.ok) errors[`${p}esito`] = e.code;
    if (!d.ok) errors[`${p}data`] = d.code;
    verifiche[key] = { esito: e.ok ? e.value : null, data: d.ok ? d.value : null };
    campi.set(postoVerifica(key), `${p}firma`);
    const firma = firmaDalForm(raw[`${p}firma`]);
    if (!firma.ok) errors[`${p}firma`] = 'invalid';
    else if (firma.firma) {
      // Подписът на проверката е подпис на изхода ѝ: без изход няма какво да се подпише.
      if (e.ok && e.value === null) errors[`${p}esito`] = 'required';
      nuove.set(postoVerifica(key), firma.firma);
    }
  }

  const togliRaw = Array.isArray(raw.togli) ? raw.togli : [raw.togli];
  const togli = new Set(
    togliRaw.filter(
      (v): v is string =>
        typeof v === 'string' && (tipoPosto(v) === 'lavoro' || tipoPosto(v) === 'verifica'),
    ),
  );

  if (!head.success || Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      ...head.data,
      inizioPrevisto: giorni.inizioPrevisto ?? null,
      finePrevista: giorni.finePrevista ?? null,
      inizioLavori: giorni.inizioLavori ?? null,
      fineLavori: giorni.fineLavori ?? null,
      inizioOra: ore.inizioOra ?? null,
      fineOra: ore.fineOra ?? null,
      lavori,
      materiali,
      verifiche,
    },
    firme: { nuove, togli },
    campi,
  };
}
