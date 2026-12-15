// Поръчки към доставчици — четене и запис (docs/spec/ordini-fornitore.md).
// Решенията са чисти в `ordini-fornitore.ts`; тук са транзакциите: номерът,
// сериализацията по поръчка (`FOR UPDATE`) и складът при получаване.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ErroreHttp, type Sessione } from "@/lib/auth";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { verificaRiferimenti } from "@/lib/riferimenti";
import { scriviAudit } from "@/lib/audit";
import { conNumero, PREFISSI } from "@/lib/numerazione";
import { fromCents } from "@/lib/totals";
import {
  erroriRicevimento,
  MASSIMO_RIGHE_ORDINE,
  MIN_MOTIVO_CHIUSURA,
  propostaRiordino,
  ricevibile,
  righeModificabili,
  statoDopoRicevimento,
  totaleOrdineCents,
  totaleRigaCents,
  transizioneManualeAmmessa,
  type StatoOrdineFornitore,
} from "@/lib/ordini-fornitore";

type Tx = Prisma.TransactionClient;

export interface RigaInput {
  articoloId?: string | null;
  descrizione: string;
  quantita: number;
  prezzoUnitario: string;
}

export interface TestataInput {
  fornitoreId: string;
  dataPrevista?: Date | null;
  note?: string | null;
}

/** Живите поръчки — тяхното неполучено количество вече „чака“. */
const STATI_VIVI: StatoOrdineFornitore[] = ["BOZZA", "INVIATO", "PARZIALE"];

const normalizzaPrezzo = (p: string) => p.trim().replace(",", ".");

/** Чужд доставчик или артикул → 422 (същото правило като навсякъде). */
async function verificaRighe(
  s: Sessione,
  fornitoreId: string | undefined,
  righe: readonly RigaInput[],
  db: Tx | typeof prisma = prisma,
) {
  await verificaRiferimenti(
    s,
    {
      fornitoreId,
      articoloId: righe
        .map((r) => r.articoloId)
        .filter((x): x is string => !!x),
    },
    db,
  );
}

async function fornitoreAttivo(s: Sessione, id: string, db: Tx) {
  const f = await db.fornitore.findFirst({
    where: { id, ...filtroTenant(s) },
    select: { attivo: true },
  });
  if (!f) throw new ErroreHttp(422, "Fornitore non valido");
  if (!f.attivo)
    throw new ErroreHttp(
      422,
      "Fornitore disattivato: riattivarlo per ordinare",
    );
}

const datiRighe = (s: Sessione, righe: readonly RigaInput[]) =>
  righe.map((r, posizione) => ({
    posizione,
    articoloId: r.articoloId ?? null,
    descrizione: r.descrizione,
    quantita: r.quantita,
    prezzoUnitario: normalizzaPrezzo(r.prezzoUnitario),
    ...tenantDiCreazione(s),
  }));

const totale = (righe: readonly RigaInput[]) =>
  fromCents(totaleOrdineCents(righe));

/** Създава чернова (с номер по фирма) и пише одита в същата транзакция. */
export async function creaOrdineFornitore(
  s: Sessione,
  testata: TestataInput,
  righe: readonly RigaInput[],
  origine?: string,
): Promise<{ id: string; numero: string }> {
  await verificaRighe(s, testata.fornitoreId, righe);
  return conNumero(
    "ordineFornitore",
    PREFISSI.ordineFornitore,
    s.tenantId ?? null,
    (numero) =>
      prisma.$transaction(async (tx) => {
        await fornitoreAttivo(s, testata.fornitoreId, tx);
        const o = await tx.ordineFornitore.create({
          data: {
            numero,
            fornitoreId: testata.fornitoreId,
            dataPrevista: testata.dataPrevista ?? null,
            note: testata.note ?? null,
            totale: totale(righe),
            utenteId: s.sub,
            ...tenantDiCreazione(s),
            righe: { create: datiRighe(s, righe) },
          },
          select: { id: true, numero: true },
        });
        await scriviAudit(
          {
            azione: "CREATE",
            entita: "ordini_fornitore",
            entitaId: o.id,
            dettagli: {
              numero: o.numero,
              righe: righe.length,
              ...(origine ? { origine } : {}),
            },
            utenteId: s.sub,
            tenantId: s.tenantId,
          },
          tx,
        );
        return o;
      }),
  );
}

/** Заключва поръчката за транзакцията и я чете в обхвата на сесията. */
async function bloccaOrdine(tx: Tx, s: Sessione, id: string) {
  await tx.$executeRaw`SELECT 1 FROM "ordini_fornitore" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const o = await tx.ordineFornitore.findFirst({
    where: { id, ...filtroTenant(s) },
    include: { righe: { orderBy: [{ posizione: "asc" }, { id: "asc" }] } },
  });
  if (!o) throw new ErroreHttp(404, "Ordine non trovato");
  return o;
}

/** Т. 2: заглавие и редове — само в чернова; тоталът — от редовете. */
export async function aggiornaBozza(
  s: Sessione,
  id: string,
  testata: TestataInput,
  righe: readonly RigaInput[],
) {
  await verificaRighe(s, testata.fornitoreId, righe);
  return prisma.$transaction(async (tx) => {
    const o = await bloccaOrdine(tx, s, id);
    if (!righeModificabili(o.stato))
      throw new ErroreHttp(409, "Si modificano solo gli ordini in bozza");
    if (testata.fornitoreId !== o.fornitoreId)
      await fornitoreAttivo(s, testata.fornitoreId, tx);
    await tx.rigaOrdineFornitore.deleteMany({ where: { ordineId: id } });
    await tx.rigaOrdineFornitore.createMany({
      data: datiRighe(s, righe).map((r) => ({ ...r, ordineId: id })),
    });
    const nuovo = totale(righe);
    await tx.ordineFornitore.update({
      where: { id },
      data: {
        fornitoreId: testata.fornitoreId,
        dataPrevista: testata.dataPrevista ?? null,
        note: testata.note ?? null,
        totale: nuovo,
      },
    });
    await scriviAudit(
      {
        azione: "UPDATE",
        entita: "ordini_fornitore",
        entitaId: id,
        dettagli: {
          righe: righe.length,
          totale: { da: o.totale.toString(), a: nuovo },
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
  });
}

/**
 * Т. 1: ръчните преходи — изпращане, анулиране, „Chiudi a saldo“.
 *
 * `versione` е `updatedAt` на ПОКАЗАНАТА поръчка: изпращане на черновата,
 * сменена междувременно, би отбелязало като изпратено не това, което е
 * видяно и свалено като PDF (409).
 */
export async function cambiaStatoOrdineFornitore(
  s: Sessione,
  id: string,
  stato: "INVIATO" | "ANNULLATO" | "CHIUSO",
  opz: { versione?: string; motivo?: string } = {},
) {
  return prisma.$transaction(async (tx) => {
    const o = await bloccaOrdine(tx, s, id);
    if (
      opz.versione &&
      o.updatedAt.getTime() !== new Date(opz.versione).getTime()
    )
      throw new ErroreHttp(
        409,
        "L'ordine è stato modificato nel frattempo: ricaricare la pagina",
      );
    if (!transizioneManualeAmmessa(o.stato, stato))
      throw new ErroreHttp(
        409,
        o.stato === "PARZIALE"
          ? "Ordine già ricevuto in parte: non si annulla, si chiude a saldo"
          : "Transizione non ammessa",
      );
    const motivo = opz.motivo?.trim() ?? "";
    if (stato === "CHIUSO" && motivo.length < MIN_MOTIVO_CHIUSURA)
      throw new ErroreHttp(
        400,
        `Indicare il motivo della chiusura (almeno ${MIN_MOTIVO_CHIUSURA} caratteri)`,
      );
    await tx.ordineFornitore.update({
      where: { id },
      data: {
        stato,
        ...(stato === "INVIATO" ? { inviatoAt: new Date() } : {}),
        ...(stato === "CHIUSO"
          ? { chiusoAt: new Date(), motivoChiusura: motivo }
          : {}),
      },
    });
    await scriviAudit(
      {
        azione: "STATE_CHANGE",
        entita: "ordini_fornitore",
        entitaId: id,
        dettagli: {
          valori: { stato: { da: o.stato, a: stato } },
          ...(stato === "CHIUSO"
            ? {
                motivo,
                nonRicevuto: o.righe
                  .filter((r) => r.quantitaRicevuta < r.quantita)
                  .map((r) => ({
                    rigaId: r.id,
                    quantita: r.quantita - r.quantitaRicevuta,
                  })),
              }
            : {}),
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return { id, stato };
  });
}

/**
 * Т. 4–5: получаване. ЕДНА транзакция — получените количества, ENTRATA в
 * склада за редовете с артикул, новото състояние и одитът. Второ получаване
 * чака заключването и вижда вече обновените количества.
 */
export async function riceviMerce(
  s: Sessione,
  id: string,
  ricevute: readonly { rigaId: string; quantita: number }[],
) {
  return prisma.$transaction(async (tx) => {
    const o = await bloccaOrdine(tx, s, id);
    if (!ricevibile(o.stato))
      throw new ErroreHttp(
        409,
        o.stato === "BOZZA"
          ? "Inviare l'ordine prima di ricevere la merce"
          : "Ordine chiuso: nulla da ricevere",
      );
    const errori = erroriRicevimento(o.righe, ricevute);
    if (errori.length)
      throw new ErroreHttp(
        422,
        errori
          .map((e) => {
            const r = o.righe.find((x) => x.id === e.rigaId);
            return r ? `${r.descrizione}: ${e.messaggio}` : e.messaggio;
          })
          .join("; "),
      );

    const movimenti: string[] = [];
    const perId = new Map(ricevute.map((r) => [r.rigaId, r.quantita]));
    for (const r of o.righe) {
      const q = perId.get(r.id) ?? 0;
      if (q <= 0) continue;
      await tx.rigaOrdineFornitore.update({
        where: { id: r.id },
        data: { quantitaRicevuta: { increment: q } },
      });
      if (!r.articoloId) continue;
      await tx.articoloMagazzino.update({
        where: { id: r.articoloId },
        data: { quantita: { increment: q } },
      });
      const m = await tx.movimentoMagazzino.create({
        data: {
          articoloId: r.articoloId,
          tipo: "ENTRATA",
          quantita: q,
          nota: `Ricevimento ordine ${o.numero}`,
          ...tenantDiCreazione(s),
        },
        select: { id: true },
      });
      movimenti.push(m.id);
      await scriviAudit(
        {
          azione: "CREATE",
          entita: "movimenti_magazzino",
          entitaId: m.id,
          dettagli: {
            tipo: "ENTRATA",
            quantita: q,
            ordineFornitore: o.numero,
          },
          utenteId: s.sub,
          tenantId: s.tenantId,
        },
        tx,
      );
    }
    const dopo = o.righe.map((r) => ({
      quantita: r.quantita,
      quantitaRicevuta: r.quantitaRicevuta + (perId.get(r.id) ?? 0),
    }));
    const stato = statoDopoRicevimento(dopo);
    await tx.ordineFornitore.update({ where: { id }, data: { stato } });
    await scriviAudit(
      {
        azione: "STATE_CHANGE",
        entita: "ordini_fornitore",
        entitaId: id,
        dettagli: {
          valori: { stato: { da: o.stato, a: stato } },
          ricevute: ricevute.filter((r) => r.quantita > 0),
          movimenti,
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return { id, stato, movimenti: movimenti.length };
  });
}

/** Поръчаното и неполучено от живите поръчки, по артикул. */
async function inOrdinePerArticolo(
  s: Sessione,
  db: Tx | typeof prisma,
): Promise<Map<string, number>> {
  const righe = await db.rigaOrdineFornitore.findMany({
    where: {
      articoloId: { not: null },
      ordine: { stato: { in: STATI_VIVI }, ...filtroTenant(s) },
    },
    select: { articoloId: true, quantita: true, quantitaRicevuta: true },
  });
  const m = new Map<string, number>();
  for (const r of righe)
    m.set(
      r.articoloId as string,
      (m.get(r.articoloId as string) ?? 0) +
        Math.max(0, r.quantita - r.quantitaRicevuta),
    );
  return m;
}

const selArticolo = {
  id: true,
  codice: true,
  nome: true,
  quantita: true,
  sogliaMinima: true,
  fornitoreId: true,
  prezzoAcquisto: true,
} as const;

async function calcolaProposta(s: Sessione, db: Tx | typeof prisma) {
  const articoli = await db.articoloMagazzino.findMany({
    where: { attivo: true, sogliaMinima: { gt: 0 }, ...filtroTenant(s) },
    select: selArticolo,
    orderBy: { codice: "asc" },
  });
  const inOrdine = await inOrdinePerArticolo(s, db);
  return {
    gruppi: propostaRiordino(articoli, inOrdine),
    articoli: new Map(articoli.map((a) => [a.id, a])),
    inOrdine,
  };
}

/** Т. 3 за екрана: групите с данните на артикула и доставчика. */
export async function leggiProposta(s: Sessione) {
  const { gruppi, articoli, inOrdine } = await calcolaProposta(s, prisma);
  const ids = gruppi.map((g) => g.fornitoreId).filter((x): x is string => !!x);
  const fornitori = new Map(
    (
      await prisma.fornitore.findMany({
        where: { id: { in: ids }, ...filtroTenant(s) },
        select: { id: true, ragioneSociale: true, attivo: true },
      })
    ).map((f) => [f.id, f]),
  );
  return gruppi.map((g) => ({
    fornitore: g.fornitoreId ? (fornitori.get(g.fornitoreId) ?? null) : null,
    righe: g.righe.map((r) => {
      const a = articoli.get(r.articoloId)!;
      return {
        articoloId: a.id,
        codice: a.codice,
        nome: a.nome,
        giacenza: a.quantita,
        sogliaMinima: a.sogliaMinima,
        inOrdine: inOrdine.get(a.id) ?? 0,
        quantita: r.quantita,
      };
    }),
  }));
}

/** Таван на черновите от едно натискане — защита от безкраен цикъл. */
const MASSIMO_BOZZE_PER_FORNITORE = 50;

/**
 * „Crea bozze“: черновите на ВИДЯНОТО — само двойките доставчик–артикул,
 * които офисът е видял в предложението; количеството е текущото (вече
 * поръчаното се изважда наново). Над 200 реда групата става няколко
 * чернови. Сериализирано по фирма и преизчислено ВЪТРЕ в заключването: две
 * натискания не поръчват два пъти — второто вижда черновите на първото.
 */
export async function creaBozzeDaProposta(
  s: Sessione,
  visti: readonly { fornitoreId: string; articoloId: string }[],
) {
  const perFornitore = new Map<string, Set<string>>();
  for (const v of visti) {
    const set = perFornitore.get(v.fornitoreId) ?? new Set<string>();
    set.add(v.articoloId);
    perFornitore.set(v.fornitoreId, set);
  }
  const creati: { id: string; numero: string }[] = [];
  for (const [fornitoreId, articoliVisti] of perFornitore) {
    for (let pezzo = 0; pezzo < MASSIMO_BOZZE_PER_FORNITORE; pezzo++) {
      const o = await conNumero(
        "ordineFornitore",
        PREFISSI.ordineFornitore,
        s.tenantId ?? null,
        (numero) =>
          prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`riordino:${s.tenantId ?? "-"}`}, 0))`;
            const { gruppi, articoli } = await calcolaProposta(s, tx);
            const g = gruppi.find((x) => x.fornitoreId === fornitoreId);
            if (!g) return null;
            const f = await tx.fornitore.findFirst({
              where: { id: fornitoreId, ...filtroTenant(s) },
              select: { attivo: true },
            });
            if (!f?.attivo) return null;
            const righe: RigaInput[] = g.righe
              .filter((r) => articoliVisti.has(r.articoloId))
              .slice(0, MASSIMO_RIGHE_ORDINE)
              .map((r) => {
                const a = articoli.get(r.articoloId)!;
                return {
                  articoloId: a.id,
                  descrizione: `${a.codice} — ${a.nome}`,
                  quantita: r.quantita,
                  prezzoUnitario: a.prezzoAcquisto?.toString() ?? "0",
                };
              });
            if (!righe.length) return null;
            const creato = await tx.ordineFornitore.create({
              data: {
                numero,
                fornitoreId,
                totale: totale(righe),
                utenteId: s.sub,
                ...tenantDiCreazione(s),
                righe: { create: datiRighe(s, righe) },
              },
              select: { id: true, numero: true },
            });
            await scriviAudit(
              {
                azione: "CREATE",
                entita: "ordini_fornitore",
                entitaId: creato.id,
                dettagli: {
                  numero: creato.numero,
                  righe: righe.length,
                  origine: "proposta di riordino",
                },
                utenteId: s.sub,
                tenantId: s.tenantId,
              },
              tx,
            );
            return creato;
          }),
      );
      if (!o) break;
      creati.push(o);
    }
  }
  return { creati };
}

/** Картичката: поръчката с редовете, доставчика и тотала на всеки ред. */
export async function leggiOrdineFornitore(s: Sessione, id: string) {
  const o = await prisma.ordineFornitore.findFirst({
    where: { id, ...filtroTenant(s) },
    include: {
      fornitore: {
        select: {
          id: true,
          ragioneSociale: true,
          partitaIva: true,
          email: true,
          pec: true,
          telefono: true,
          indirizzo: true,
        },
      },
      righe: {
        orderBy: [{ posizione: "asc" }, { id: "asc" }],
        include: { articolo: { select: { codice: true, quantita: true } } },
      },
    },
  });
  if (!o) return null;
  return {
    ...o,
    righe: o.righe.map((r) => ({
      ...r,
      totale: fromCents(
        totaleRigaCents(r.quantita, r.prezzoUnitario.toString()),
      ),
    })),
  };
}
