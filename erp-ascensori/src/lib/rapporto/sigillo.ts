// Отпечатъкът и печатът на рапорта за интервенция (docs/spec/rapporto-intervento.md, т. 3, 6, 9).
//
// Отпечатъкът живее в `impronta.ts` (и в браузъра); тук е само печатът. ОТПЕЧАТЪКЪТ е SHA-256 на каноничното съдържание — полетата в постоянен ред, върху вече нормализираните стойности.
// Смята се с Web Crypto (`crypto.subtle`), за да е ЕДИН И СЪЩ на телефона (офлайн подписът носи отпечатъка на
// видяното) и на сървъра. Затова тук няма `node:crypto` в отпечатъка, а часът е низ по часовника на Рим, до минута:
// телефон в друга часова зона би дал друг ISO момент за същото „09:10“ (F8 на Разбивача).
//
// ПЕЧАТЪТ е HMAC-SHA256 с `CHIAVE_SIGILLO` — само на сървъра. `kid` казва с кой ключ е положен: предишният ключ само
// проверява, непознатият дава „verifica impossibile“, не „non corrisponde“ (F7). Канонът е договор: смяна = нов етикет.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const ETICHETTA_SIGILLO = "erp/rapporto/sigillo/v1";
const MIN_CHIAVE = 32;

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
  /** ISO — кога е подписан; при новите = `confermatoAt`, при старите — истинският час на подписа отпреди. */
  firmatoAt: string;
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
        d.firmatoAt,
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
