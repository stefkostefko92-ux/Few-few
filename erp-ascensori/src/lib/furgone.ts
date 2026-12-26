// Складът в буса (docs/spec/magazzino-furgone.md) — ЧИСТО. Наличността се
// движи само през движения; тук са правилата, транзакциите са в `furgone-db.ts`.

import { LIVELLO, type Ruolo } from "@/lib/roles";

/** Т. 1: количество ≥ 1, цяло; източникът не слиза под нула. */
export function erroreTrasferimento(
  quantita: number,
  disponibile: number,
): string | null {
  if (!Number.isInteger(quantita) || quantita < 1) return "Quantità non valida";
  if (quantita > disponibile)
    return `Quantità non disponibile: disponibili ${disponibile}`;
  return null;
}

/** Причината при инвентаризация — задължителна. */
export const MIN_MOTIVO_INVENTARIO = 5;

/** Т. 2: корекцията = преброено − налично; нула → нищо не се пише. */
export function rettificaInventario(attuale: number, contato: number): number {
  if (!Number.isInteger(contato) || contato < 0)
    throw new Error("Quantità contata non valida");
  return contato - attuale;
}

/**
 * Т. 3: материалът в рапорта — от буса на техника, ако в него стига; иначе
 * от централния склад (`automezzoId: null`).
 */
export function fonteMateriale(
  furgone: { id: string; disponibile: number } | null,
  quantita: number,
): { automezzoId: string | null } {
  return furgone && furgone.disponibile >= quantita
    ? { automezzoId: furgone.id }
    : { automezzoId: null };
}

/** Т. 4: баркодът — без интервали и управляващи знаци, главни; до 64. */
export function normalizzaBarcode(v: string): string | null {
  const s = v.replace(/[\s\p{Cc}]/gu, "").toUpperCase();
  return s && s.length <= 64 ? s : null;
}

/**
 * Трансфер и инвентаризация: RESPONSABILE и нагоре — всеки бус; TECNICO —
 * само буса, чийто шофьор е служителят на акаунта му (той товари своя).
 */
export function puoMovimentareFurgone(
  ruolo: Ruolo,
  dipendenteId: string | null,
  automezzo: { conducenteId: string | null },
): boolean {
  if (LIVELLO[ruolo] <= LIVELLO.RESPONSABILE) return true;
  return (
    ruolo === "TECNICO" &&
    dipendenteId !== null &&
    automezzo.conducenteId === dipendenteId
  );
}

/** Под минимума за буса — само ако е зададен. */
export function sottoSogliaFurgone(
  quantita: number,
  sogliaMinima: number | null,
): boolean {
  return sogliaMinima !== null && quantita < sogliaMinima;
}
