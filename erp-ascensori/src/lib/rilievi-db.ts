// Връзката с Rilievi Impianti (docs/spec/rilievi.md, етап 1): ключът
// (шифрован), заявките към API-то на Rilievi и прилагането на избраните полета.
// Правилата са чисти в `rilievi.ts`, шифроването — в `cifratura.ts`.
//
// Rilievi е ЧУЖД сървър за гестионала: таймаут, таван на отговора, схема — и
// нищо не тече на фон. Недостъпен Rilievi значи грешка с причина при
// натискане, не счупена страница.

import type { z } from "zod";
import { ErroreHttp, type Sessione } from "@/lib/auth";
import { conRls } from "@/lib/rls";
import { consenti, LIMITI } from "@/lib/rate-limit";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { impianti } from "@/lib/entities";
import { cifra, cifraturaDisponibile, decifra } from "@/lib/cifratura";
import {
  chiaveRilieviValida,
  differenzeRilievo,
  elencoSchedeSchema,
  linkRicerca,
  linkScheda,
  normalizzaMatricola,
  prefissoChiave,
  schedaSchema,
  scegliScheda,
  SCOPO_CHIAVE_RILIEVI,
  urlRilievi,
  valoriDaApplicare,
} from "@/lib/rilievi";

const TIMEOUT_MS = 8_000;
const MASSIMO_BYTE = 2_000_000;
/** Страници на търсенето по матрикула (по 100 карти в Rilievi). */
const MASSIMO_PAGINE = 5;

const NON_DISPONIBILE =
  "Collegamento a Rilievi non disponibile su questo server (manca CHIAVE_CIFRATURA o RILIEVI_URL non è valido)";
const NON_CONFIGURATO =
  "Collegamento a Rilievi non configurato: un amministratore aggiunge la chiave in «Integrazioni»";

const disponibile = () => cifraturaDisponibile() && urlRilievi() !== null;

/**
 * Таванът на заявките към Rilievi — за ВСЯКА изходяща заявка, не за
 * действието: едно сравнение е до 6 заявки (страниците + картата). Ключът на
 * Rilievi е на фирмата и има свой таван (600/ч), затова два брояча: по
 * акаунт (един човек в цикъл) и по фирма (сборът на всички). Първо личният —
 * отказ там не харчи фирмения.
 */
function limitaRilievi(s: Sessione) {
  const ora = 60 * 60_000;
  if (
    !consenti(`rilievi:${s.sub}`, LIMITI.rilievi, ora) ||
    !consenti(`rilievi-t:${s.tenantId ?? "-"}`, LIMITI.rilieviAzienda, ora)
  )
    throw new ErroreHttp(
      429,
      "Troppe richieste a Rilievi: riprovare fra qualche minuto",
    );
}

export async function statoRilievi(s: Sessione, conPrefisso: boolean) {
  const r = await conRls(s, (tx) =>
    tx.integrazioneRilievi.findFirst({
      where: filtroTenant(s),
      select: { prefisso: true, verificataAt: true },
    }),
  );
  return {
    disponibile: disponibile(),
    url: urlRilievi(),
    configurata: r !== null,
    prefisso: conPrefisso ? (r?.prefisso ?? null) : null,
    verificataAt: r?.verificataAt ?? null,
  };
}

export async function salvaChiaveRilievi(s: Sessione, chiave: string) {
  if (!disponibile()) throw new ErroreHttp(409, NON_DISPONIBILE);
  if (!chiaveRilieviValida(chiave))
    throw new ErroreHttp(
      400,
      "Chiave non valida: copiare la chiave «rk_…» creata in Rilievi (Impostazioni → Chiavi API)",
    );
  const prefisso = prefissoChiave(chiave);
  const chiaveCifrata = cifra(chiave, SCOPO_CHIAVE_RILIEVI);
  return conRls(s, async (tx) => {
    const prima = await tx.integrazioneRilievi.findFirst({
      where: filtroTenant(s),
      select: { id: true, prefisso: true },
    });
    const r = prima
      ? await tx.integrazioneRilievi.update({
          where: { id: prima.id },
          data: { chiaveCifrata, prefisso, verificataAt: null },
        })
      : await tx.integrazioneRilievi.create({
          data: { chiaveCifrata, prefisso, ...tenantDiCreazione(s) },
        });
    await scriviAudit(
      {
        azione: prima ? "UPDATE" : "CREATE",
        entita: "integrazioni_rilievi",
        entitaId: r.id,
        // Префиксът — да, ключът — никога.
        dettagli: {
          valori: { prefisso: { da: prima?.prefisso ?? null, a: prefisso } },
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return { configurata: true, prefisso };
  });
}

export async function rimuoviChiaveRilievi(s: Sessione) {
  await conRls(s, async (tx) => {
    const r = await tx.integrazioneRilievi.findFirst({
      where: filtroTenant(s),
      select: { id: true, prefisso: true },
    });
    if (!r) return;
    await tx.integrazioneRilievi.delete({ where: { id: r.id } });
    await scriviAudit(
      {
        azione: "DELETE",
        entita: "integrazioni_rilievi",
        entitaId: r.id,
        dettagli: { prefisso: r.prefisso },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
  });
  return { configurata: false };
}

async function chiaveDi(s: Sessione): Promise<string> {
  if (!disponibile()) throw new ErroreHttp(409, NON_DISPONIBILE);
  const r = await conRls(s, (tx) =>
    tx.integrazioneRilievi.findFirst({
      where: filtroTenant(s),
      select: { chiaveCifrata: true },
    }),
  );
  if (!r) throw new ErroreHttp(409, NON_CONFIGURATO);
  try {
    return decifra(r.chiaveCifrata, SCOPO_CHIAVE_RILIEVI);
  } catch {
    throw new ErroreHttp(
      409,
      "La chiave di Rilievi salvata non è più leggibile (chiave di cifratura del server cambiata): reinserirla in «Integrazioni»",
    );
  }
}

/** Тялото — до `MASSIMO_BYTE`, четено на части: огромен отговор не влиза в паметта. */
async function testoLimitato(res: Response): Promise<string> {
  const lettore = res.body?.getReader();
  if (!lettore) return "";
  const parti: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await lettore.read();
    if (done) break;
    n += value.length;
    if (n > MASSIMO_BYTE) {
      await lettore.cancel();
      throw new ErroreHttp(502, "Risposta di Rilievi troppo grande");
    }
    parti.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(parti));
}

/**
 * Една заявка към API-то на Rilievi с ключа на фирмата (и за етап 2 —
 * `rilievi-preventivi-db.ts`). 404 → null; всичко друго, освен 2xx — ясна
 * грешка; ключ без нужното право (`ambito_mancante`) — 409 с какво да се направи.
 */
export async function chiedi<S extends z.ZodTypeAny>(
  s: Sessione,
  percorso: string,
  schema: S,
): Promise<z.infer<S> | null> {
  const chiave = await chiaveDi(s);
  limitaRilievi(s);
  const base = urlRilievi() as string;
  let res: Response;
  try {
    res = await fetch(base + percorso, {
      headers: {
        Authorization: `Bearer ${chiave}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      // Пренасочване към друг адрес би отнесло ключа там.
      redirect: "error",
      cache: "no-store",
    });
  } catch {
    throw new ErroreHttp(502, "Rilievi non risponde: riprovare più tardi");
  }
  if (res.status === 403) {
    // Ключът е верен, но няма правото (етап 2: „Preventivi“ е отделно право).
    let motivo: unknown = null;
    try {
      motivo = (JSON.parse(await testoLimitato(res)) as { errore?: unknown })
        .errore;
    } catch {
      motivo = null;
    }
    // Правото, което липсва, е на ресурса, който се иска — картите или офертите.
    if (motivo === "ambito_mancante") {
      const [cosa, diritto] = percorso.startsWith("/api/v1/schede")
        ? ["alle schede", "«Schede»"]
        : ["ai preventivi", "«Preventivi»"];
      throw new ErroreHttp(
        409,
        `La chiave di Rilievi non dà accesso ${cosa}: crearne una con ${diritto} in Rilievi (Impostazioni → Chiavi API) e inserirla in «Integrazioni»`,
      );
    }
  }
  if (!res.ok) {
    // Тялото на отказа не се чете — но се освобождава, иначе връзката виси
    // до таймаута на сокета.
    await res.body?.cancel().catch(() => {});
    if (res.status === 401 || res.status === 403)
      throw new ErroreHttp(
        502,
        "Rilievi ha rifiutato la chiave: verificarla o crearne una nuova in Rilievi",
      );
    if (res.status === 404) return null;
    if (res.status === 429)
      throw new ErroreHttp(
        502,
        "Rilievi: troppe richieste con la chiave dell'azienda, riprovare fra qualche minuto",
      );
    throw new ErroreHttp(
      502,
      `Rilievi non risponde correttamente (errore ${res.status}): riprovare più tardi`,
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(await testoLimitato(res));
  } catch (e) {
    if (e instanceof ErroreHttp) throw e;
    throw new ErroreHttp(502, "Risposta non valida da Rilievi");
  }
  const p = schema.safeParse(json);
  if (!p.success) throw new ErroreHttp(502, "Risposta non valida da Rilievi");
  return p.data;
}

export async function verificaCollegamentoRilievi(s: Sessione) {
  const r = await chiedi(s, "/api/v1/schede?p=1", elencoSchedeSchema);
  if (!r) throw new ErroreHttp(502, "Rilievi non risponde correttamente");
  await conRls(s, (tx) =>
    tx.integrazioneRilievi.updateMany({
      where: filtroTenant(s),
      data: { verificataAt: new Date() },
    }),
  );
  return { ok: true, schede: r.totale };
}

const SELEZIONE_IMPIANTO = {
  id: true,
  matricola: true,
  marca: true,
  portata: true,
  persone: true,
  fermate: true,
  anno: true,
  indirizzo: true,
  updatedAt: true,
} as const;

async function impiantoDi(s: Sessione, id: string) {
  const i = await conRls(s, (tx) =>
    tx.impianto.findFirst({
      where: { id, ...filtroTenant(s) },
      select: SELEZIONE_IMPIANTO,
    }),
  );
  if (!i) throw new ErroreHttp(404, "Impianto non trovato");
  return i;
}

/**
 * Картите, които търсенето на Rilievi връща за матрикулата — страница по
 * страница (до `MASSIMO_PAGINE`): търсенето е по подниз, точното съвпадение
 * може да е след сто сходни.
 */
async function schedePerMatricola(s: Sessione, matricola: string) {
  const righe: z.infer<typeof elencoSchedeSchema>["schede"] = [];
  for (let p = 1; p <= MASSIMO_PAGINE; p++) {
    const elenco = await chiedi(
      s,
      `/api/v1/schede?q=${encodeURIComponent(matricola)}&p=${p}`,
      elencoSchedeSchema,
    );
    if (!elenco) break;
    righe.push(...elenco.schede);
    if (p >= (elenco.pagine ?? 1)) break;
  }
  return righe;
}

/** Сравнението — нищо не се записва. */
export async function confrontaRilievo(s: Sessione, impiantoId: string) {
  const i = await impiantoDi(s, impiantoId);
  const base = urlRilievi() as string;
  const scelta = scegliScheda(
    await schedePerMatricola(s, i.matricola),
    i.matricola,
  );
  const comune = {
    versione: i.updatedAt,
    ricerca: linkRicerca(base, i.matricola),
  };
  if (!scelta) return { scheda: null, altre: 0, differenze: [], ...comune };
  const det = await chiedi(s, `/api/v1/schede/${scelta.id}`, schedaSchema);
  if (!det) return { scheda: null, altre: 0, differenze: [], ...comune };
  return {
    scheda: {
      id: det.id,
      data: det.data ?? null,
      aggiornataIl: det.aggiornataIl ?? null,
      link: linkScheda(base, det.id),
    },
    altre: scelta.altre,
    differenze: differenzeRilievo(i, det.campi),
    ...comune,
  };
}

/**
 * Прилагането: картата се тегли НАНОВО от Rilievi (стойностите от браузъра
 * не се ползват), матрикулата се сверява, записът е условен по ДВЕТЕ версии
 * на видяното — импианта (`versione`) и картата (`versioneScheda`, нейното
 * `aggiornataIl`): поправен междувременно оглед би записал стойност, която
 * човекът не е видял. Одитът — в транзакцията.
 */
export async function applicaRilievo(
  s: Sessione,
  impiantoId: string,
  d: {
    schedaId: string;
    campi: string[];
    versione: string;
    versioneScheda: string | null;
  },
) {
  const i = await impiantoDi(s, impiantoId);
  const det = await chiedi(s, `/api/v1/schede/${d.schedaId}`, schedaSchema);
  if (!det) throw new ErroreHttp(404, "Scheda non trovata in Rilievi");
  if (
    normalizzaMatricola(String(det.campi.matricola ?? "")) !==
    normalizzaMatricola(i.matricola)
  )
    throw new ErroreHttp(
      422,
      "La scheda di Rilievi è di un'altra matricola: nulla è stato modificato",
    );
  if ((det.aggiornataIl ?? null) !== d.versioneScheda)
    throw new ErroreHttp(
      409,
      "La scheda di Rilievi è cambiata dopo il confronto: ripetere il confronto",
    );
  const valori = valoriDaApplicare(det.campi, d.campi);
  if (!Object.keys(valori).length)
    throw new ErroreHttp(422, "Nessun campo da applicare");
  const p = impianti.schemaUpdate.safeParse(valori);
  if (!p.success)
    throw new ErroreHttp(422, "Valori di Rilievi non validi per l'impianto");

  return conRls(s, async (tx) => {
    const upd = await tx.impianto.updateMany({
      where: { id: i.id, updatedAt: new Date(d.versione) },
      data: p.data as object,
    });
    if (upd.count === 0)
      throw new ErroreHttp(
        409,
        "L'impianto è stato modificato nel frattempo: ripetere il confronto",
      );
    const prima = i as unknown as Record<string, unknown>;
    await scriviAudit(
      {
        azione: "UPDATE",
        entita: "impianti",
        entitaId: i.id,
        dettagli: {
          origine: "Rilievi",
          schedaRilievi: det.id,
          valori: Object.fromEntries(
            Object.entries(valori).map(([k, v]) => [
              k,
              { da: prima[k] === null ? null : String(prima[k]), a: String(v) },
            ]),
          ),
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return tx.impianto.findUniqueOrThrow({
      where: { id: i.id },
      select: SELEZIONE_IMPIANTO,
    });
  });
}
