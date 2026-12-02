// Отпечатъкът на рапорта (docs/spec/rapporto-intervento.md, т. 3, 10) — БЕЗ `node:crypto` и без `Buffer`: същият
// модул върви в браузъра (офлайн подписът носи отпечатъка на видяното) и на сървъра. Печатът (HMAC, ключът) е в
// `sigillo.ts`, само на сървъра. Канонът е договор: смяна на полетата или на реда им = нов етикет.

import { lavoriSalvati, type Lavoro } from "@/lib/rapporto/lavori";
import {
  CONTROLLI_ART15,
  type CampoControllo,
} from "@/lib/normativa/verifiche";

export const ETICHETTA = "erp/rapporto/v1";
/** Подписаните преди печата — запечатани веднъж при деплоя: доказват „непроменено оттогава“. */
export const ETICHETTA_STORICO = "erp/rapporto/legacy/v1";
/** Показаното, записано при потвърждението (F2): страницата и PDF-ът рисуват САМО него след подписа. */
export interface Istantanea {
  impianto: { matricola: string; indirizzo: string } | null;
  tecnico: string | null;
  ordine: { numero: string; oggetto: string };
  materiali: { codice: string; nome: string; quantita: string }[];
  ruoloFirmatario: string | null;
}

/** Съдържанието, вече нормализирано (същият zod модул на телефона и на сървъра). */
export interface ContenutoRapporto {
  tenantId: string | null;
  /** `chiaveClient` или id на рапорта. */
  chiave: string;
  /** „YYYY-MM-DDTHH:mm“ по Рим (`minutoRoma`). */
  dataOra: string;
  oraArrivo: string | null;
  oraFine: string | null;
  ordineLavoroId: string;
  tipoIntervento: string;
  segnalato: string;
  statoArrivo: string | null;
  lavori: Lavoro[];
  controlli: Record<string, boolean | null>;
  proveFunzionamento: boolean | null;
  statoPartenza: string | null;
  esito: string;
  /** „2.50“ (`oreCanoniche`). */
  oreLavoro: string;
  altriTecnici: string;
  descrizione: string;
  noteCliente: string;
  materiali: string;
  istantanea: Istantanea;
}

/** Часовете — „1,5“ и „1.5“ са „1.50“. */
export function oreCanoniche(v: string): string {
  const n = Number(v.trim().replace(",", ".") || "0");
  return Number.isFinite(n) ? n.toFixed(2) : v;
}

const MINUTO_ROMA = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Моментът като „YYYY-MM-DDTHH:mm“ по часовника на Рим. */
export function minutoRoma(d: Date): string {
  const p = Object.fromEntries(
    MINUTO_ROMA.formatToParts(d).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Каноничният низ: масив в постоянен ред — JSON на масив не зависи от реда на ключовете. */
function canone(c: ContenutoRapporto, etichetta: string): string {
  const i = c.istantanea;
  return JSON.stringify([
    etichetta,
    c.tenantId,
    c.chiave,
    c.dataOra,
    c.oraArrivo,
    c.oraFine,
    c.ordineLavoroId,
    c.tipoIntervento,
    c.segnalato,
    c.statoArrivo,
    c.lavori.map((l) => [l.parte, l.azione, l.descrizione, l.quantita]),
    Object.keys(c.controlli)
      .sort()
      .map((k) => [k, c.controlli[k]]),
    c.proveFunzionamento,
    c.statoPartenza,
    c.esito,
    c.oreLavoro,
    c.altriTecnici,
    c.descrizione,
    c.noteCliente,
    c.materiali,
    [
      i.impianto && [i.impianto.matricola, i.impianto.indirizzo],
      i.tecnico,
      [i.ordine.numero, i.ordine.oggetto],
      i.materiali.map((m) => [m.codice, m.nome, m.quantita]),
      i.ruoloFirmatario,
    ],
  ]);
}

/** SHA-256 (hex) на каноничното съдържание — еднакво в браузъра и в Node. */
export async function improntaContenuto(
  c: ContenutoRapporto,
  etichetta: string = ETICHETTA,
): Promise<string> {
  const byte = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canone(c, etichetta)),
  );
  return Array.from(new Uint8Array(byte), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** Редът на рапорта — от базата (Date, Decimal) или от JSON-а в браузъра (низове): резултатът е същият. */
export type RigaRapporto = {
  id: string;
  tenantId: string | null;
  chiaveClient: string | null;
  dataOra: Date | string;
  oraArrivo: string | null;
  oraFine: string | null;
  ordineLavoroId: string;
  tipoIntervento: string;
  segnalato: string | null;
  statoArrivo: string | null;
  lavori: unknown;
  proveFunzionamento: boolean | null;
  statoPartenza: string | null;
  esito: string;
  oreLavoro: string | number | { toString(): string };
  altriTecnici: string | null;
  descrizione: string;
  noteCliente: string | null;
  materiali: string | null;
} & Partial<Record<CampoControllo, boolean | null>>;

/** Нормализираното съдържание — същото на телефона и на сървъра (F8). */
export function contenutoDaRiga(
  r: RigaRapporto,
  istantanea: Istantanea,
): ContenutoRapporto {
  return {
    tenantId: r.tenantId ?? null,
    chiave: r.chiaveClient ?? r.id,
    dataOra: minutoRoma(new Date(r.dataOra)),
    oraArrivo: r.oraArrivo ?? null,
    oraFine: r.oraFine ?? null,
    ordineLavoroId: r.ordineLavoroId,
    tipoIntervento: r.tipoIntervento,
    segnalato: r.segnalato ?? "",
    statoArrivo: r.statoArrivo ?? null,
    lavori: lavoriSalvati(r.lavori),
    controlli: Object.fromEntries(
      CONTROLLI_ART15.map((c) => [c.campo, r[c.campo] ?? null]),
    ),
    proveFunzionamento: r.proveFunzionamento ?? null,
    statoPartenza: r.statoPartenza ?? null,
    esito: r.esito,
    oreLavoro: oreCanoniche(String(r.oreLavoro)),
    altriTecnici: r.altriTecnici ?? "",
    descrizione: r.descrizione,
    noteCliente: r.noteCliente ?? "",
    materiali: r.materiali ?? "",
    istantanea,
  };
}

/** Редът с връзките, от които се рисува рапортът (`includeRapporto` в `conferma-db.ts`). */
export interface RelazioniRapporto {
  impianto: {
    matricola: string;
    indirizzo: string | null;
    comune: string | null;
  } | null;
  tecnico: { nome: string; cognome: string } | null;
  ordineLavoro: { numero: string; oggetto: string };
  materialiUsati: {
    quantita: number;
    articolo: { codice: string; nome: string };
  }[];
}

/** Снимката на показаното (F2): след потвърждението страницата и PDF-ът рисуват само нея. */
export function istantaneaDa(
  r: RelazioniRapporto,
  ruoloFirmatario: string | null | undefined,
): Istantanea {
  const ruolo = ruoloFirmatario?.trim();
  return {
    impianto: r.impianto
      ? {
          matricola: r.impianto.matricola,
          indirizzo: [r.impianto.indirizzo, r.impianto.comune]
            .filter((x): x is string => !!x)
            .join(", "),
        }
      : null,
    tecnico: r.tecnico ? `${r.tecnico.nome} ${r.tecnico.cognome}`.trim() : null,
    ordine: { numero: r.ordineLavoro.numero, oggetto: r.ordineLavoro.oggetto },
    materiali: r.materialiUsati.map((m) => ({
      codice: m.articolo.codice,
      nome: m.articolo.nome,
      quantita: String(m.quantita),
    })),
    ruoloFirmatario: ruolo ? ruolo : null,
  };
}
