// Ri.Ba. — кандидати, дистинта, изходи (docs/spec/riba.md). Форматът и
// проверките са чисти в `riba.ts`; тук са транзакциите и снимките.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ErroreHttp, type Sessione } from "@/lib/auth";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { conNumero, PREFISSI } from "@/lib/numerazione";
import { fromCents, toCents } from "@/lib/totals";
import { importoDaIncassare } from "@/lib/fiscale/pagamenti";
import { ricalcolaPagamenti } from "@/lib/totali-db";
import { emettiEvento } from "@/lib/webhook/emetti";
import {
  dataCbi,
  erroriCreditore,
  erroriEffetto,
  generaFileRiba,
  numeroRicevuta,
  type CreditoreRiba,
  type EffettoRibaInput,
} from "@/lib/riba";

/** Начинът на плащане по кодировката на SDI: MP12 = RIBA. */
export const MODALITA_RIBA = "MP12";

const includeFattura = {
  condominio: true,
  amministratore: true,
} satisfies Prisma.FatturaInclude;

type FatturaRiba = Prisma.FatturaGetPayload<{ include: typeof includeFattura }>;

/** Остатъкът за плащане — същото изчисление като плащанията. */
function residuoCents(f: FatturaRiba): number {
  return (
    importoDaIncassare({
      imponibile: toCents(f.totaleNetto),
      imposta: toCents(f.totaleIva),
      ritenuta: toCents(f.ritenutaImporto),
      splitPayment: f.splitPayment,
    }) - toCents(f.totalePagato)
  );
}

const dataIt = (d: Date) =>
  d.toLocaleDateString("it-IT", { timeZone: "Europe/Rome" });

/** Длъжникът — като за SDI: кондоминиумът, ако го има, иначе администраторът. */
function effettoDa(f: FatturaRiba, progressivo: number): EffettoRibaInput {
  const c = f.condominio;
  const a = f.amministratore;
  const debitore = c
    ? {
        denominazione: c.nome,
        codiceFiscale: c.codiceFiscale,
        indirizzo: c.indirizzo,
        cap: c.cap,
        citta: c.citta,
        provincia: c.provincia,
        abi: c.abiAppoggio,
        cab: c.cabAppoggio,
      }
    : {
        denominazione:
          a?.ragioneSociale ?? `${a?.nome ?? ""} ${a?.cognome ?? ""}`.trim(),
        codiceFiscale: a?.codiceFiscale ?? a?.partitaIva ?? null,
        indirizzo: a?.indirizzo ?? null,
        cap: a?.cap ?? null,
        citta: a?.citta ?? null,
        provincia: a?.provincia ?? null,
        abi: a?.abiAppoggio ?? null,
        cab: a?.cabAppoggio ?? null,
      };
  return {
    progressivo,
    numeroRicevuta: numeroRicevuta(f.numero) ?? 0,
    scadenza: f.dataScadenza ?? new Date(0),
    importoCents: residuoCents(f),
    debitore,
    riferimento:
      `Fattura ${f.numero} del ${dataIt(f.data)}` +
      (f.oggetto ? ` - ${f.oggetto}` : ""),
  };
}

function problemi(f: FatturaRiba, oggi: Date): string[] {
  const p: string[] = [];
  if (!f.dataScadenza) p.push("Scadenza della fattura mancante");
  if (numeroRicevuta(f.numero) === null)
    p.push("Numero della fattura non utilizzabile come numero di ricevuta");
  const e = effettoDa(f, 1);
  return [
    ...p,
    ...erroriEffetto(e, oggi).filter(
      (x) => !(x === "Scadenza già passata" && !f.dataScadenza),
    ),
  ];
}

async function creditore(
  tenantId: string | null,
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<CreditoreRiba> {
  const d = await db.datiAzienda.findFirst({ where: { tenantId } });
  return {
    codiceSia: d?.codiceSia ?? null,
    iban: d?.iban ?? null,
    ragioneSociale: d?.ragioneSociale ?? "",
    indirizzo: d?.indirizzo ?? null,
    cap: d?.cap ?? null,
    citta: d?.citta ?? null,
    provincia: d?.provincia ?? null,
    codiceFiscale: d?.partitaIva ?? d?.codiceFiscale ?? null,
  };
}

/** Издадени, по RiBa, с остатък и без жив ефект. */
function whereCandidati(s: Sessione, ids?: string[]): Prisma.FatturaWhereInput {
  return {
    ...filtroTenant(s),
    ...(ids ? { id: { in: ids } } : {}),
    tipo: "EMESSA",
    stato: { in: ["EMESSA", "INVIATA", "SCADUTA"] },
    modalitaPagamento: MODALITA_RIBA,
    statoPagamento: { not: "PAGATA" },
    effettiRiba: { none: { stato: { in: ["PRESENTATO", "PAGATO"] } } },
  };
}

/** Кандидатите до падеж `scadenzaFino` — годните и непълните с причината. */
export async function candidatiRiba(
  s: Sessione,
  scadenzaFino: Date,
  oggi = new Date(),
) {
  const [fatture, cred] = await Promise.all([
    prisma.fattura.findMany({
      where: {
        ...whereCandidati(s),
        OR: [{ dataScadenza: null }, { dataScadenza: { lte: scadenzaFino } }],
      },
      include: includeFattura,
      orderBy: [{ dataScadenza: "asc" }, { numero: "asc" }],
      take: 1000,
    }),
    creditore(s.tenantId ?? null),
  ]);
  return {
    creditore: erroriCreditore(cred),
    righe: fatture
      .map((f) => ({ f, residuo: residuoCents(f) }))
      .filter((x) => x.residuo > 0)
      .map(({ f, residuo }) => ({
        id: f.id,
        numero: f.numero,
        data: f.data,
        scadenza: f.dataScadenza,
        debitore: effettoDa(f, 1).debitore.denominazione,
        importo: fromCents(residuo),
        problemi: problemi(f, oggi),
      })),
  };
}

/**
 * Дистинта от избраните — в ЕДНА транзакция, сериализирана по фирма. Годността
 * се проверява наново вътре; негодните се връщат с причината. Двойна заявка
 * за една фактура спира и частичният уникален индекс в базата.
 */
export async function creaDistinta(
  s: Sessione,
  ids: readonly string[],
  oggi = new Date(),
) {
  return conNumero(
    "distintaRiba",
    PREFISSI.distintaRiba,
    s.tenantId ?? null,
    (numero) =>
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`riba:${s.tenantId ?? "-"}`}, 0))`;
        const cred = await creditore(s.tenantId ?? null, tx);
        const errCred = erroriCreditore(cred);
        if (errCred.length) throw new ErroreHttp(422, errCred.join("; "));
        const fatture = await tx.fattura.findMany({
          where: whereCandidati(s, [...new Set(ids)]),
          include: includeFattura,
          orderBy: [{ dataScadenza: "asc" }, { numero: "asc" }],
        });
        const scartate: { numero: string; motivi: string[] }[] = [];
        const pronte: FatturaRiba[] = [];
        for (const f of fatture) {
          const m = residuoCents(f) > 0 ? problemi(f, oggi) : ["Già pagata"];
          if (m.length) scartate.push({ numero: f.numero, motivi: m });
          else pronte.push(f);
        }
        const saltate = ids.length - fatture.length;
        if (!pronte.length)
          throw new ErroreHttp(
            422,
            "Nessuna fattura pronta per la distinta" +
              (scartate.length
                ? `: ${scartate.map((x) => `${x.numero} (${x.motivi.join(", ")})`).join("; ")}`
                : ""),
          );
        const effetti = pronte.map((f, i) => effettoDa(f, i + 1));
        const nomeSupporto = `${numero.replace(/\D/g, "")}${dataCbi(oggi)}`;
        const contenuto = generaFileRiba({
          creditore: cred,
          nomeSupporto,
          dataCreazione: oggi,
          effetti,
        });
        const totale = effetti.reduce((n, e) => n + e.importoCents, 0);
        const d = await tx.distintaRiba.create({
          data: {
            numero,
            nomeSupporto,
            dataCreazione: oggi,
            numeroEffetti: effetti.length,
            totale: fromCents(totale),
            contenuto,
            utenteId: s.sub,
            ...tenantDiCreazione(s),
            effetti: {
              create: effetti.map((e, i) => ({
                fatturaId: pronte[i].id,
                progressivo: e.progressivo,
                numeroRicevuta: e.numeroRicevuta,
                scadenza: e.scadenza,
                importo: fromCents(e.importoCents),
                riferimento: e.riferimento,
                condominioId: pronte[i].condominioId,
                amministratoreId: pronte[i].condominioId
                  ? null
                  : pronte[i].amministratoreId,
                debitore: e.debitore.denominazione,
                codiceFiscale: e.debitore.codiceFiscale ?? "",
                indirizzo: e.debitore.indirizzo ?? "",
                cap: e.debitore.cap ?? "",
                citta: e.debitore.citta ?? "",
                provincia: e.debitore.provincia,
                abi: e.debitore.abi ?? "",
                cab: e.debitore.cab ?? "",
                ...tenantDiCreazione(s),
              })),
            },
          },
          select: { id: true, numero: true, numeroEffetti: true },
        });
        await scriviAudit(
          {
            azione: "CREATE",
            entita: "distinte_riba",
            entitaId: d.id,
            dettagli: {
              numero: d.numero,
              effetti: d.numeroEffetti,
              totale: fromCents(totale),
              fatture: pronte.map((f) => f.numero),
            },
            utenteId: s.sub,
            tenantId: s.tenantId,
          },
          tx,
        );
        return { ...d, totale: fromCents(totale), scartate, saltate };
      }),
  );
}

/** Файлът — съхранените байтове; свалянето се записва в одита. */
export async function fileDistinta(s: Sessione, id: string) {
  const d = await prisma.distintaRiba.findFirst({
    where: { id, ...filtroTenant(s) },
    select: { id: true, numero: true, nomeSupporto: true, contenuto: true },
  });
  if (!d) return null;
  await scriviAudit({
    azione: "EXPORT",
    entita: "distinte_riba",
    entitaId: d.id,
    dettagli: { numero: d.numero, file: `${d.nomeSupporto}.txt` },
    utenteId: s.sub,
    tenantId: s.tenantId,
  });
  return d;
}

export type EsitoRiba = "PAGATO" | "INSOLUTO";

/**
 * Изходът на един ефект — еднократен (условен запис по PRESENTATO). PAGATO
 * записва плащането (MP12) в СЪЩАТА транзакция и преизчислява фактурата.
 */
export async function registraEsito(
  s: Sessione,
  id: string,
  esito: EsitoRiba,
  opz: { data?: Date | null; nota?: string | null } = {},
): Promise<"ok" | "saltato"> {
  return prisma.$transaction(async (tx) => {
    const e = await tx.effettoRiba.findFirst({
      where: { id, ...filtroTenant(s) },
      include: { distinta: { select: { numero: true } } },
    });
    if (!e) throw new ErroreHttp(404, "Effetto non trovato");
    // Ключалката на фактурата — същата като при ръчно плащане: сумата на
    // постъпленията не се смята върху две различни снимки.
    await tx.$queryRaw`SELECT 1 FROM "fatture" WHERE id = ${e.fatturaId}::uuid FOR UPDATE`;
    const quando = opz.data ?? new Date();
    const upd = await tx.effettoRiba.updateMany({
      where: { id, stato: "PRESENTATO" },
      data: { stato: esito, esitoAt: quando, nota: opz.nota ?? null },
    });
    if (upd.count === 0) return "saltato";

    let pagamentoId: string | null = null;
    if (esito === "PAGATO") {
      const statoPrima = (
        await tx.fattura.findUniqueOrThrow({
          where: { id: e.fatturaId },
          select: { statoPagamento: true },
        })
      ).statoPagamento;
      const p = await tx.pagamento.create({
        data: {
          fatturaId: e.fatturaId,
          data: quando,
          importo: e.importo,
          modalita: MODALITA_RIBA,
          riferimento: `Ri.Ba. ${e.distinta.numero} n. ${e.progressivo}`,
          utenteId: s.sub,
          ...tenantDiCreazione(s),
        },
        select: { id: true },
      });
      pagamentoId = p.id;
      await tx.effettoRiba.update({ where: { id }, data: { pagamentoId } });
      await ricalcolaPagamenti(e.fatturaId, tx);
      const f = await tx.fattura.findUniqueOrThrow({
        where: { id: e.fatturaId },
        select: {
          numero: true,
          statoPagamento: true,
          totalePagato: true,
          totaleLordo: true,
        },
      });
      if (statoPrima !== "PAGATA" && f.statoPagamento === "PAGATA")
        await emettiEvento(
          "fattura.pagata",
          {
            id: e.fatturaId,
            numero: f.numero,
            totalePagato: String(f.totalePagato),
            totaleLordo: String(f.totaleLordo),
          },
          s.tenantId ?? null,
          tx,
        );
    }
    await scriviAudit(
      {
        azione: "STATE_CHANGE",
        entita: "effetti_riba",
        entitaId: id,
        dettagli: {
          valori: { stato: { da: "PRESENTATO", a: esito } },
          distinta: e.distinta.numero,
          importo: String(e.importo),
          ...(pagamentoId ? { pagamentoId } : {}),
          ...(opz.nota ? { nota: opz.nota } : {}),
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return "ok";
  });
}
