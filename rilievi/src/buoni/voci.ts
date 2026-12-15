import { PARTI } from '../interventi/lavori.js';

/**
 * „Buono di lavoro“, направен наново (собственикът, 30 ноември 2026 — „Искам да преработиш напълно изгледа и
 * текстовете на … buono di lavoro за да нямат нищо общо с това което са сега за да нямаме проблеми с copyright“;
 * изборът му: „Lavori, materiali, verifiche nostre“). Частите на листа, без база; всички думи са наши.
 *
 * - „Cantiere“: номерът, комитентът, уредбата (адрес, матрикула), препратката (поръчка или оферта), отговорникът
 *   на работите и предвидените дни — колоните на `BuonoLavoro`.
 * - „Lavori“: редове — частта на уредбата (същите части като в „Rapporto di intervento“), какво се прави,
 *   докъде е стигнало (`STATI`), денят и подпис по избор, вързан за реда.
 * - „Materiali“: каквото е монтирано — описание, количество, доставчик (без подпис).
 * - „Verifiche alla riconsegna“: НАШИЯТ списък (`VERIFICHE`) — с какво уредбата се предава след работите;
 *   изход положителен / отрицателен / неприложимо, ден и подпис по избор.
 * - „Sicurezza e interruzioni“: дали е предаден планът за безопасност (POS), мерките, спиранията на уредбата
 *   и на работите; „Tempi e squadra“: начало и край с часа, техниците; бележки.
 * - Подписите долу (`FIRME_FINALI`) — отговорникът на работите и комитентът, всеки по избор.
 */

export { PARTI };
export type { Parte } from '../interventi/lavori.js';

/** Докъде е стигнала работата на реда. */
export const STATI = ['daFare', 'inCorso', 'fatto', 'nonEseguito'] as const;
export type Stato = (typeof STATI)[number];
export const isStato = (value: unknown): value is Stato =>
  typeof value === 'string' && (STATI as readonly string[]).includes(value);

/** Изходът на проверка при предаването. */
export const ESITI = ['positivo', 'negativo', 'nonApplicabile'] as const;
export type Esito = (typeof ESITI)[number];
export const isEsito = (value: unknown): value is Esito =>
  typeof value === 'string' && (ESITI as readonly string[]).includes(value);

/** Проверките при предаването на уредбата — в реда им (текстовете: `buoni.verifica.<ключ>`). */
export const VERIFICHE = [
  'sicurezze',
  'paracadute',
  'porte',
  'livellamento',
  'comandi',
  'allarme',
  'illuminazione',
] as const;
export type VerificaKey = (typeof VERIFICHE)[number];

/** Подписите долу на листа — в реда им. */
export const FIRME_FINALI = ['responsabile', 'committente'] as const;
export type FirmaFinale = (typeof FIRME_FINALI)[number];

/** Най-много редове с работа и материали на лист; формата показва записаните и още `RIGHE_VUOTE` празни. */
export const MAX_LAVORI = 30;
export const MAX_MATERIALI = 30;
export const RIGHE_VUOTE = 3;
/** Индексите на редовете във формата, които сървърът чете (празните между тях не броят). */
export const MAX_INDICE = 60;

export const MAX = {
  numero: 40,
  committente: 120,
  indirizzo: 200,
  matricola: 40,
  riferimento: 60,
  responsabile: 80,
  descrizione: 300,
  materiale: 200,
  quantita: 20,
  fornitore: 80,
  sicurezza: 2000,
  interruzioni: 4000,
  tecnici: 200,
  note: 4000,
} as const;

/** Постоянният id на ред с работа: 8 малки шестнадесетични знака (сървърът го дава на новия ред). */
export const ID_RIGA = /^[0-9a-f]{8}$/;
