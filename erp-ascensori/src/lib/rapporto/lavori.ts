// Редовете „Lavori eseguiti“ на рапорта за интервенция и състоянието на уредбата при пристигане и при тръгване —
// думите и мерките на Rilievi (`rilievi/src/interventi/lavori.ts`; docs/spec/rapporto-intervento.md). Чисто.
//
// Входът (API-то на формата и офлайн опашката) е СТРОГ: непозната част, твърде дълъг текст или твърде много редове
// са грешка с обяснение, нищо не се записва. Записаното се чете с НЕДОВЕРИЕ: невалидният ред отпада, рапортът се
// показва — повреден JSON в базата не бива да спре документа.

import { z } from "zod";

/** Частите на уредбата — същите като в Rilievi (разделите на картата за оглед). */
export const PARTI = [
  "quadro",
  "argano",
  "centralina",
  "funi",
  "limitatore",
  "portePiano",
  "porteCabina",
  "cabina",
  "bottoniere",
  "vano",
  "fossa",
  "locale",
  "allarme",
  "luci",
  "elettrico",
  "altro",
] as const;
export type Parte = (typeof PARTI)[number];

export const ETICHETTA_PARTE: Record<Parte, string> = {
  quadro: "Quadro di manovra",
  argano: "Macchina di trazione",
  centralina: "Centralina idraulica",
  funi: "Funi e pulegge",
  limitatore: "Limitatore e paracadute",
  portePiano: "Porte di piano e serrature",
  porteCabina: "Porte di cabina e operatore",
  cabina: "Cabina",
  bottoniere: "Bottoniere e segnalazioni",
  vano: "Vano di corsa",
  fossa: "Fossa",
  locale: "Locale macchine",
  allarme: "Allarme e telesoccorso",
  luci: "Illuminazione",
  elettrico: "Impianto elettrico",
  altro: "Altro",
};

/** Какво е направено с частта. */
export const AZIONI = [
  "controllo",
  "regolazione",
  "pulizia",
  "riparazione",
  "sostituzione",
  "montaggio",
  "ripristino",
] as const;
export type Azione = (typeof AZIONI)[number];

export const ETICHETTA_AZIONE: Record<Azione, string> = {
  controllo: "Controllato",
  regolazione: "Regolato",
  pulizia: "Pulito e lubrificato",
  riparazione: "Riparato",
  sostituzione: "Sostituito",
  montaggio: "Fornito e montato",
  ripristino: "Rimesso in servizio",
};

/** В какво състояние е заварена уредбата. */
export const STATI_ARRIVO = ["IN_SERVIZIO", "CON_ANOMALIE", "FERMO"] as const;
export type StatoArrivo = (typeof STATI_ARRIVO)[number];

export const ETICHETTA_STATO_ARRIVO: Record<StatoArrivo, string> = {
  IN_SERVIZIO: "In servizio",
  CON_ANOMALIE: "In servizio con anomalie",
  FERMO: "Fermo",
};

/** В какво състояние се оставя — без него рапортът не се подписва. */
export const STATI_PARTENZA = [
  "IN_SERVIZIO",
  "DA_RICONTROLLARE",
  "IN_ATTESA_RICAMBI",
  "FERMO_PER_SICUREZZA",
] as const;
export type StatoPartenza = (typeof STATI_PARTENZA)[number];

export const ETICHETTA_STATO_PARTENZA: Record<StatoPartenza, string> = {
  IN_SERVIZIO: "In servizio",
  DA_RICONTROLLARE: "In servizio, da ricontrollare",
  IN_ATTESA_RICAMBI: "Fermo, in attesa di ricambi",
  FERMO_PER_SICUREZZA: "Fermo per motivi di sicurezza",
};

/** Най-много редове на един рапорт — листът е една страница A4. */
export const MAX_LAVORI = 20;
const MAX = { descrizione: 160, quantita: 20 } as const;

export interface Lavoro {
  parte: Parte;
  azione: Azione;
  descrizione: string;
  quantita: string;
}

/** Без управляващи знаци, интервалите събрани — редът е на един ред. */
const unaRiga = (v: string): string =>
  v
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const testo = (max: number) =>
  z
    .string()
    .optional()
    .transform((v) => unaRiga(v ?? ""))
    .pipe(z.string().max(max, `Al massimo ${max} caratteri`));

const schemaLavoro = z.object({
  parte: z.enum(PARTI, { message: "Parte dell'impianto non valida" }),
  azione: z.enum(AZIONI, { message: "Azione non valida" }),
  descrizione: testo(MAX.descrizione),
  quantita: testo(MAX.quantita),
});

/** Входът: най-много `MAX_LAVORI` реда, всеки проверен. */
export const schemaLavori = z
  .array(schemaLavoro)
  .max(MAX_LAVORI, `Al massimo ${MAX_LAVORI} righe di lavoro`);

/** Записаното в базата — само валидните редове, в реда им, до `MAX_LAVORI`; другото отпада. */
export function lavoriSalvati(raw: unknown): Lavoro[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((r) => {
      const p = schemaLavoro.safeParse(r);
      return p.success ? [p.data] : [];
    })
    .slice(0, MAX_LAVORI);
}
