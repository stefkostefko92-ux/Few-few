// Отпечатъкът и печатът на рапорта за интервенция (docs/spec/rapporto-intervento.md, т. 3, 6, 9).
//
// ОТПЕЧАТЪКЪТ е SHA-256 на каноничното съдържание — полетата в постоянен ред, върху вече нормализираните стойности.
// Смята се с Web Crypto (`crypto.subtle`), за да е ЕДИН И СЪЩ на телефона (офлайн подписът носи отпечатъка на
// видяното) и на сървъра. Затова тук няма `node:crypto` в отпечатъка, а часът е низ по часовника на Рим, до минута:
// телефон в друга часова зона би дал друг ISO момент за същото „09:10“ (F8 на Разбивача).
//
// ПЕЧАТЪТ е HMAC-SHA256 с `CHIAVE_SIGILLO` — само на сървъра. `kid` казва с кой ключ е положен: предишният ключ само
// проверява, непознатият дава „verifica impossibile“, не „non corrisponde“ (F7). Канонът е договор: смяна = нов етикет.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Lavoro } from "@/lib/rapporto/lavori";

export const ETICHETTA = "erp/rapporto/v1";
/** Подписаните преди печата — запечатани веднъж при деплоя: доказват „непроменено оттогава“. */
export const ETICHETTA_STORICO = "erp/rapporto/legacy/v1";
const ETICHETTA_SIGILLO = "erp/rapporto/sigillo/v1";
const MIN_CHIAVE = 32;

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
  return Buffer.from(byte).toString("hex");
}

/** Какво покрива печатът освен отпечатъка. */
export interface DatiSigillo {
  impronta: string;
  hashTecnico: string;
  hashCliente: string;
  nomeTecnico: string;
  nomeCliente: string;
  numero: string;
  /** ISO, с милисекундите. */
  confermatoAt: string;
  confermatoDa: string;
}

/** Кой ключ е положил печата: първите 16 знака на SHA-256 на ключа. */
export function kidDi(chiave: string): string {
  return createHash("sha256")
    .update(`erp/sigillo/kid\n${chiave}`)
    .digest("hex")
    .slice(0, 16);
}

export function sigilloDi(chiave: string, d: DatiSigillo): string {
  if (chiave.length < MIN_CHIAVE)
    throw new Error("CHIAVE_SIGILLO troppo corta (almeno 32 caratteri)");
  return createHmac("sha256", chiave)
    .update(
      JSON.stringify([
        ETICHETTA_SIGILLO,
        d.impronta,
        d.hashTecnico,
        d.hashCliente,
        d.nomeTecnico,
        d.nomeCliente,
        d.numero,
        d.confermatoAt,
        d.confermatoDa,
      ]),
    )
    .digest("hex");
}

export type StatoSigillo = "valido" | "non_corrisponde" | "impossibile";

/** Проверката при всяко показване и PDF. Ключът — по `kid`; без него — „impossibile“, не „non corrisponde“. */
export function verificaSigillo(
  riga: DatiSigillo & { sigillo: string; sigilloKid: string },
  chiavi: { attuale?: string; precedente?: string },
): StatoSigillo {
  const chiave = [chiavi.attuale, chiavi.precedente].find(
    (k): k is string => !!k && kidDi(k) === riga.sigilloKid,
  );
  if (!chiave) return "impossibile";
  const atteso = Buffer.from(sigilloDi(chiave, riga), "hex");
  const dato = Buffer.from(riga.sigillo, "hex");
  return dato.length === atteso.length && timingSafeEqual(dato, atteso)
    ? "valido"
    : "non_corrisponde";
}
