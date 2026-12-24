// Офертата от Rilievi → гестионала (docs/spec/rilievi.md, етап 2): списъкът,
// внасянето и потвърждението. Правилата са чисти в `rilievi-preventivi.ts`;
// заявките към Rilievi минават през `chiedi` (таймаут, таван, Zod, таван на
// заявките). Нищо не тече на фон: всичко е при натискане.

import { Prisma } from "@prisma/client";
import { ErroreHttp, type Sessione } from "@/lib/auth";
import { conRls } from "@/lib/rls";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { conNumero, PREFISSI } from "@/lib/numerazione";
import { ricalcolaPreventivo } from "@/lib/totali-db";
import { improntaPreventivo } from "@/lib/approvazione";
import { toCents } from "@/lib/totals";
import { chiedi } from "@/lib/rilievi-db";
import { normalizzaMatricola, urlRilievi } from "@/lib/rilievi";
import {
  ESITO_DA_RILIEVI,
  dataDecisione,
  elencoPreventiviRilieviSchema,
  giorniValidita,
  importabile,
  improntaErp,
  improntaRilievi,
  notaImportazione,
  preventivoRilieviSchema,
  problemaImportazione,
  taglia,
  vociDaRilievi,
  type EsitoRilievi,
  type PreventivoRilievi,
} from "@/lib/rilievi-preventivi";

const NON_PRESENTE =
  "Il preventivo non è più presente in Rilievi (eliminato, o tornato in bozza): nulla è cambiato";

const linkPreventivo = (id: string) =>
  `${urlRilievi() as string}/preventivi/${encodeURIComponent(id)}`;

/** Една оферта; друга от поисканата (недоверен отговор) — 502, не запис под чужд ключ. */
async function dettaglio(s: Sessione, id: string) {
  const det = await chiedi(
    s,
    `/api/v1/preventivi/${encodeURIComponent(id)}`,
    preventivoRilieviSchema,
  );
  if (det && det.id !== id)
    throw new ErroreHttp(502, "Risposta non valida da Rilievi");
  return det;
}

/** Списъкът от Rilievi + кои вече живеят тук (без отказаните). */
export async function elencoPreventiviRilievi(
  s: Sessione,
  o: { q?: string | null; p?: number; scheda?: string | null },
) {
  const qs = new URLSearchParams();
  if (o.q) qs.set("q", o.q);
  if (o.p && o.p > 1) qs.set("p", String(o.p));
  if (o.scheda) qs.set("scheda", o.scheda);
  const elenco = await chiedi(
    s,
    `/api/v1/preventivi${qs.size ? `?${qs}` : ""}`,
    elencoPreventiviRilieviSchema,
  );
  if (!elenco)
    throw new ErroreHttp(
      409,
      "I preventivi non sono attivi per l'azienda in Rilievi",
    );
  const ids = elenco.preventivi.map((p) => p.id);
  const importati = ids.length
    ? await conRls(s, (tx) =>
        tx.preventivo.findMany({
          where: {
            ...filtroTenant(s),
            rilieviId: { in: ids },
            stato: { not: "RIFIUTATO" },
          },
          select: { id: true, numero: true, rilieviId: true },
        }),
      )
    : [];
  const perId = new Map(importati.map((p) => [p.rilieviId, p]));
  return {
    totale: elenco.totale,
    pagina: elenco.pagina,
    pagine: elenco.pagine,
    preventivi: elenco.preventivi.map((p) => {
      const qui = perId.get(p.id);
      return {
        ...p,
        importabile: importabile(p.stato),
        importato: qui ? { id: qui.id, numero: qui.numero } : null,
        link: linkPreventivo(p.id),
      };
    }),
  };
}

/** Импиантът по матрикулата на картата — само при ЕДНО съвпадение във фирмата. */
async function impiantoPerMatricola(
  tx: Prisma.TransactionClient,
  s: Sessione,
  matricola: string | null | undefined,
) {
  const m = normalizzaMatricola(matricola);
  if (!m) return null;
  const righe = await tx.$queryRaw<
    { id: string; amministratoreId: string | null }[]
  >`
    SELECT "id", "amministratoreId" FROM "impianti"
    WHERE "tenantId" IS NOT DISTINCT FROM ${s.tenantId ?? null}::uuid
      AND upper(regexp_replace("matricola", ${"\\s"}, '', 'g')) = ${m}
    LIMIT 2`;
  return righe.length === 1 ? righe[0] : null;
}

/** Администраторът по P. IVA на клиента — само ако е ЕДИНСТВЕН активен във фирмата. */
async function amministratorePerPiva(
  tx: Prisma.TransactionClient,
  s: Sessione,
  piva: string | null,
) {
  const p = (piva ?? "").replace(/\s/g, "").toUpperCase().replace(/^IT/, "");
  if (!p) return null;
  const righe = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "amministratori"
    WHERE "tenantId" IS NOT DISTINCT FROM ${s.tenantId ?? null}::uuid
      AND "attivo"
      AND regexp_replace(upper(regexp_replace(coalesce("partitaIva", ''), ${"\\s"}, '', 'g')), '^IT', '') = ${p}
    LIMIT 2`;
  return righe.length === 1 ? righe[0].id : null;
}

const SELEZIONE_PER_IMPRONTA = {
  id: true,
  numero: true,
  stato: true,
  oggetto: true,
  descrizione: true,
  note: true,
  validitaGiorni: true,
  totaleNetto: true,
  totaleIva: true,
  totaleLordo: true,
  rilieviId: true,
  rilieviNumero: true,
  rilieviImpronta: true,
  rilieviImprontaErp: true,
  voci: {
    select: {
      descrizione: true,
      quantita: true,
      prezzoUnitario: true,
      aliquotaIva: true,
      totale: true,
      ordine: true,
    },
    orderBy: { ordine: "asc" },
  },
} as const satisfies Prisma.PreventivoSelect;

/**
 * Внасянето. Офертата се тегли ПРЕДИ номерацията (`conNumero` повтаря при
 * всеки P2002 — без нова заявка към Rilievi); в транзакцията — ключалка по
 * (фирма, офертата) и проверка → 409 с номера; сборовете се сверяват и след
 * записа, иначе всичко се връща.
 */
export async function importaPreventivoRilievi(s: Sessione, rilieviId: string) {
  const det = await dettaglio(s, rilieviId);
  if (!det)
    throw new ErroreHttp(
      404,
      "Preventivo non trovato in Rilievi (le bozze non si importano)",
    );
  const problema = problemaImportazione(det);
  if (problema) throw new ErroreHttp(422, problema);
  const voci = vociDaRilievi(det.righe);
  const descrizione = det.note ? taglia(det.note) : null;
  const note = notaImportazione(det);
  const validitaGiorni = giorniValidita(det, new Date());
  const rilieviImpronta = improntaRilievi(det);
  const rilieviImprontaErp = improntaErp({
    oggetto: det.oggetto,
    descrizione,
    note,
    validitaGiorni,
    voci: voci.map((v, ordine) => ({ ...v, ordine })),
  });

  return conNumero(
    "preventivo",
    PREFISSI.preventivo,
    s.tenantId ?? null,
    (numero) =>
      conRls(s, async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`rilievi-preventivo:${s.tenantId ?? "-"}:${det.id}`}, 0))`;
        const gia = await tx.preventivo.findFirst({
          where: {
            ...filtroTenant(s),
            rilieviId: det.id,
            stato: { not: "RIFIUTATO" },
          },
          select: { numero: true },
        });
        if (gia)
          throw new ErroreHttp(
            409,
            `Preventivo già importato da Rilievi come ${gia.numero}`,
          );
        const imp = await impiantoPerMatricola(tx, s, det.scheda?.matricola);
        const amministratoreId =
          imp?.amministratoreId ??
          (await amministratorePerPiva(tx, s, det.cliente.piva));
        let p: { id: string; numero: string };
        try {
          p = await tx.preventivo.create({
            data: {
              numero,
              stato: "INVIATO",
              oggetto: det.oggetto,
              descrizione,
              validitaGiorni,
              impiantoId: imp?.id ?? null,
              amministratoreId,
              note,
              utenteId: s.sub,
              rilieviId: det.id,
              rilieviNumero: det.numero,
              rilieviImpronta,
              rilieviImprontaErp,
              ...tenantDiCreazione(s),
            },
            select: { id: true, numero: true },
          });
        } catch (e) {
          // Дубълът по произхода не е сблъсък на номера — без повторения.
          if (
            e instanceof Prisma.PrismaClientKnownRequestError &&
            e.code === "P2002" &&
            String(e.meta?.target ?? "").includes("rilievi")
          )
            throw new ErroreHttp(409, "Preventivo già importato da Rilievi");
          throw e;
        }
        await tx.vocePreventivo.createMany({
          data: voci.map((v, ordine) => ({
            preventivoId: p.id,
            ...v,
            ordine,
          })),
        });
        await ricalcolaPreventivo(p.id, tx);
        const t = await tx.preventivo.findUniqueOrThrow({
          where: { id: p.id },
          select: { totaleNetto: true, totaleIva: true, totaleLordo: true },
        });
        if (
          toCents(String(t.totaleNetto)) !== det.imponibile ||
          toCents(String(t.totaleIva)) !== det.imposta ||
          toCents(String(t.totaleLordo)) !== det.totale
        )
          throw new ErroreHttp(
            422,
            "I totali non coincidono con quelli di Rilievi: nulla è stato importato",
          );
        await scriviAudit(
          {
            azione: "CREATE",
            entita: "preventivi",
            entitaId: p.id,
            // Произходът — да; клиентът и сумите — не (минимизация).
            dettagli: {
              numero: p.numero,
              origine: "Rilievi",
              rilieviNumero: det.numero,
              statoRilievi: det.stato,
              righe: voci.length,
            },
            utenteId: s.sub,
            tenantId: s.tenantId,
          },
          tx,
        );
        return p;
      }),
  );
}

async function importato(s: Sessione, id: string) {
  const p = await conRls(s, (tx) =>
    tx.preventivo.findFirst({
      where: { id, ...filtroTenant(s) },
      select: SELEZIONE_PER_IMPRONTA,
    }),
  );
  if (!p) throw new ErroreHttp(404, "Preventivo non trovato");
  if (!p.rilieviId)
    throw new ErroreHttp(409, "Preventivo non importato da Rilievi");
  return p as typeof p & { rilieviId: string };
}

async function dettaglioPresente(s: Sessione, rilieviId: string) {
  const det = await dettaglio(s, rilieviId);
  if (!det) throw new ErroreHttp(409, NON_PRESENTE);
  return det;
}

/** Статусът в Rilievi на внесената оферта и сменено ли е нещо от двете страни. */
export async function statoPreventivoRilievi(s: Sessione, id: string) {
  const p = await importato(s, id);
  const det = await dettaglioPresente(s, p.rilieviId);
  return {
    stato: det.stato,
    statoIl: det.statoIl,
    statoQui: p.stato,
    numero: det.numero,
    modificatoInRilievi: improntaRilievi(det) !== p.rilieviImpronta,
    modificatoQui: improntaErp(p) !== p.rilieviImprontaErp,
    link: linkPreventivo(det.id),
  };
}

const ETICHETTA_RILIEVI: Record<PreventivoRilievi["stato"], string> = {
  BOZZA: "Bozza",
  INVIATO: "Inviato",
  ACCETTATO: "Accettato",
  RIFIUTATO: "Rifiutato",
};
const giornoIt = (d: Date) =>
  new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);

/**
 * Потвърждението: изходът в Rilievi става изход тук — само ако Rilievi още
 * казва това, съдържанието там е внесеното и тук никой не го е пипал. Първо
 * `FOR UPDATE` на офертата, после сверката — промяна на ред (условният запис в
 * `voci.ts` чака ключалката) не може да се промъкне между тях.
 */
export async function confermaEsitoRilievi(
  s: Sessione,
  id: string,
  esito: EsitoRilievi,
) {
  const prima = await importato(s, id);
  if (prima.stato !== "INVIATO")
    throw new ErroreHttp(
      409,
      "Si conferma solo un preventivo «Inviato»: riportarlo a «Inviato» se è scaduto",
    );
  const det = await dettaglioPresente(s, prima.rilieviId);
  if (det.stato !== ESITO_DA_RILIEVI[esito])
    throw new ErroreHttp(
      409,
      `In Rilievi il preventivo è «${ETICHETTA_RILIEVI[det.stato]}»: nulla è cambiato`,
    );
  if (improntaRilievi(det) !== prima.rilieviImpronta)
    throw new ErroreHttp(
      409,
      "Il preventivo è stato modificato in Rilievi dopo l'importazione: segnarlo come «Rifiutato» qui e importare la nuova versione",
    );
  const decisoAt = dataDecisione(det, new Date());
  if (!decisoAt)
    throw new ErroreHttp(
      502,
      "Risposta non valida da Rilievi (data della decisione)",
    );

  return conRls(s, async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "preventivi" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const p = await tx.preventivo.findFirst({
      where: { id, ...filtroTenant(s) },
      select: SELEZIONE_PER_IMPRONTA,
    });
    if (!p || p.stato !== "INVIATO")
      throw new ErroreHttp(
        409,
        "Stato modificato da un'altra operazione: riprovare",
      );
    if (improntaErp(p) !== p.rilieviImprontaErp)
      throw new ErroreHttp(
        409,
        "Il preventivo è stato modificato nel gestionale dopo l'importazione: riportarlo com'era o importare di nuovo da Rilievi",
      );
    const parola = esito === "APPROVATO" ? "Accettato" : "Rifiutato";
    await tx.preventivo.update({
      where: { id },
      data: {
        stato: esito,
        decisoAt,
        decisoDa: "Rilievi Impianti",
        decisioneNota: `${parola} in Rilievi il ${giornoIt(decisoAt)}; confermato da ${s.nome} il ${giornoIt(new Date())}`,
        decisioneImpronta: improntaPreventivo(p),
      },
    });
    await scriviAudit(
      {
        azione: "STATE_CHANGE",
        entita: "preventivi",
        entitaId: id,
        dettagli: {
          valori: { stato: { da: "INVIATO", a: esito } },
          origine: "Rilievi",
          rilieviNumero: p.rilieviNumero,
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return tx.preventivo.findUniqueOrThrow({ where: { id } });
  });
}
