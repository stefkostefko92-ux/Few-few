// Опашката на телефона — съхранението и пращането (браузър).
//
// Решенията (какво значи отговорът, колко се чака, кое се праща) са ЧИСТИ, в
// `coda-offline.ts`, и са тествани там. Тук е само IndexedDB и `fetch`; мери
// се от e2e (`tests/e2e/rapportino-offline.spec.ts`), с реално изключена мрежа.
//
// IndexedDB, не localStorage: рапортът с подпис е десетки KB, а localStorage е
// синхронен (спира страницата) и браузърът го чисти по-лесно под натиск.

import { apiFetch } from "@/lib/fetch-client";
import {
  attesaDopo,
  daInviare,
  esitoRisposta,
  firmaDaRifare,
  type FirmaInCoda,
  type VoceCoda,
} from "@/lib/coda-offline";

const DB = "ea-coda";
const STORE = "rapportini";
/** Събитието, с което интерфейсът научава, че опашката се е сменила. */
export const EVENTO_CODA = "ea:coda";

function apri(): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains(STORE))
        r.result.createObjectStore(STORE, { keyPath: "chiave" });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}

async function operazione<T>(
  modo: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await apri();
  try {
    return await new Promise<T>((ok, ko) => {
      const tx = db.transaction(STORE, modo);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => ok(req.result);
      tx.onerror = () => ko(tx.error);
      tx.onabort = () => ko(tx.error);
    });
  } finally {
    db.close();
  }
}

function avvisa() {
  window.dispatchEvent(new CustomEvent(EVENTO_CODA));
}

export async function vociInCoda(): Promise<VoceCoda[]> {
  if (typeof indexedDB === "undefined") return [];
  return operazione("readonly", (s) => s.getAll() as IDBRequest<VoceCoda[]>);
}

export async function salvaVoce(v: VoceCoda): Promise<void> {
  await operazione("readwrite", (s) => s.put(v));
  avvisa();
}

export async function eliminaVoce(chiave: string): Promise<void> {
  await operazione("readwrite", (s) => s.delete(chiave));
  avvisa();
}

/** Подписът към рапорт, който още чака в опашката. */
export async function aggiungiFirma(
  chiave: string,
  firma: FirmaInCoda,
): Promise<void> {
  const v = (await vociInCoda()).find((x) => x.chiave === chiave);
  if (!v) return;
  await salvaVoce({ ...v, firma });
}

let inCorso = false;

/**
 * Праща чакащите на влезлия потребител — рапорт, после подпис. Един пуск
 * наведнъж: `online`, таймерът и отварянето на страница могат да съвпаднат.
 * Връща колко записа са завършени.
 */
export async function sincronizza(utenteId: string | null): Promise<number> {
  if (inCorso || typeof indexedDB === "undefined") return 0;
  inCorso = true;
  let fatti = 0;
  try {
    for (const v of daInviare(await vociInCoda(), utenteId, new Date())) {
      let voce = v;
      if (voce.stato === "attesa") {
        const r = await apiFetch<{ id?: string; error?: string }>(
          `/api/ordini/${voce.ordineId}/rapportini`,
          {
            method: "POST",
            body: JSON.stringify({
              ...voce.rapportino,
              chiaveClient: voce.chiave,
            }),
          },
        );
        const esito = esitoRisposta(r.stato);
        if (esito === "accesso") break;
        if (esito !== "fatto" || !r.dati.id) {
          // 2xx без `id` не бива да се случва; ако стане — нов опит, не загуба.
          await rinvia(
            voce,
            esito === "fatto" ? "riprova" : esito,
            r.dati.error,
          );
          continue;
        }
        voce = { ...voce, stato: "inviato", rapportinoId: r.dati.id };
        if (!voce.firma) {
          await eliminaVoce(voce.chiave);
          fatti++;
          continue;
        }
        await salvaVoce(voce);
      }
      if (voce.stato === "inviato" && voce.rapportinoId && voce.firma) {
        const vecchia = firmaDaRifare(voce.firma);
        if (vecchia) {
          await rinvia(voce, "rifiutato", vecchia);
          continue;
        }
        // Без `updatedAt`: телефонът не знае версията на сървъра — решава отпечатъкът (т. 10).
        const r = await apiFetch<{ error?: string }>(
          `/api/rapportini/${voce.rapportinoId}/conferma`,
          { method: "POST", body: JSON.stringify(voce.firma) },
        );
        const esito = esitoRisposta(r.stato);
        if (esito === "accesso") break;
        if (esito !== "fatto") {
          await rinvia(voce, esito, r.dati.error);
          continue;
        }
        await eliminaVoce(voce.chiave);
        fatti++;
      } else if (voce.stato === "inviato") {
        // Изпратен без подпис, подписът не дойде: нищо повече за правене.
        await eliminaVoce(voce.chiave);
        fatti++;
      }
    }
  } finally {
    inCorso = false;
  }
  return fatti;
}

async function rinvia(
  v: VoceCoda,
  esito: "riprova" | "rifiutato",
  errore?: string,
): Promise<void> {
  const tentativi = v.tentativi + 1;
  await salvaVoce(
    esito === "rifiutato"
      ? {
          ...v,
          tentativi,
          stato: "rifiutato",
          errore: errore ?? "Rifiutato dal server",
        }
      : {
          ...v,
          tentativi,
          prossimoTentativoAt: new Date(
            Date.now() + attesaDopo(tentativi),
          ).toISOString(),
        },
  );
}
