// Опашката на телефона за рапортите без покритие — чистите решения
// (docs/spec/rapportino-offline.md). Съхранението (IndexedDB) е в
// `coda-offline-idb.ts`; тук няма браузър и няма часовник по подразбиране.

/**
 * „Firma e conferma“ на телефона (docs/spec/rapporto-intervento.md, т. 10): двата подписа и отпечатъкът на
 * показаното. Записите отпреди Фаза 3а нямат отпечатък — сървърът вече не ги приема (`firmaDaRifare`).
 */
export interface FirmaInCoda {
  firmaTecnico?: string;
  firmaTecnicoNome?: string;
  impronta?: string;
  firmaCliente: string;
  firmatarioNome: string;
  firmatarioRuolo: string | null;
}

/** Стар подпис в опашката (без отпечатък): отказ с причината, подписва се наново онлайн (F1). */
export function firmaDaRifare(f: FirmaInCoda): string | null {
  return f.impronta && f.firmaTecnico && f.firmaTecnicoNome
    ? null
    : "Firma salvata con la versione precedente: firmare di nuovo con «Firma e conferma»";
}

export interface VoceCoda {
  /** `chiaveClient` на рапорта — и ключ на записа в опашката. */
  chiave: string;
  /** Кой го е записал: праща се само от неговата сесия (т. 6). */
  utenteId: string;
  ordineId: string;
  /** ISO — кога е записан на телефона. */
  creataAt: string;
  tentativi: number;
  /** ISO — не преди този момент; `null` = веднага. */
  prossimoTentativoAt: string | null;
  /**
   * `attesa` — за пращане; `inviato` — рапортът е записан, остава подписът;
   * `rifiutato` — сървърът е отказал, чака човек (т. 7).
   */
  stato: "attesa" | "inviato" | "rifiutato";
  rapportino: Record<string, unknown>;
  /** `id`, върнат от сървъра — нужен за подписа. */
  rapportinoId?: string;
  firma?: FirmaInCoda;
  /** Причината при отказ — показва се на човека. */
  errore?: string;
}

export type Esito = "fatto" | "riprova" | "accesso" | "rifiutato";

/**
 * Какво значи отговорът (т. 7). `0` е паднала мрежа (`apiFetch`). Еднакво за рапорта и за подписа: повторът на
 * подпис след загубен отговор получава 200 от сървъра (записаните подписи и отпечатък са същите), а 409 — „потвърден
 * с ДРУГИ подписи“ — и 422 — „друг отпечатък“, „firma già usata“ — са отказ: подписът остава при човека с причината,
 * не изчезва от телефона като „готово“ (docs/spec/rapporto-intervento.md, т. 10 — F3 на Разбивача).
 */
export function esitoRisposta(stato: number): Esito {
  if (stato >= 200 && stato < 300) return "fatto";
  if (stato === 401) return "accesso";
  if (stato === 0 || stato >= 500 || stato === 408 || stato === 429)
    return "riprova";
  return "rifiutato";
}

export const ATTESA_MIN_MS = 5_000;
export const ATTESA_MAX_MS = 300_000;

/** Чакане след n-ия неуспешен опит: 5 s, 10 s, 20 s … до 5 минути. */
export function attesaDopo(tentativi: number): number {
  const n = Math.max(1, tentativi);
  return Math.min(ATTESA_MAX_MS, ATTESA_MIN_MS * 2 ** Math.min(n - 1, 20));
}

/**
 * Записите за пращане СЕГА: на влезлия потребител, неотказани, с изтекло
 * чакане — по реда на записване (рапортите на един ордин в реда, в който са
 * писани).
 */
export function daInviare(
  voci: readonly VoceCoda[],
  utenteId: string | null,
  ora: Date,
): VoceCoda[] {
  if (!utenteId) return [];
  return voci
    .filter(
      (v) =>
        v.utenteId === utenteId &&
        v.stato !== "rifiutato" &&
        (!v.prossimoTentativoAt ||
          new Date(v.prossimoTentativoAt).getTime() <= ora.getTime()),
    )
    .sort((a, b) => a.creataAt.localeCompare(b.creataAt));
}
