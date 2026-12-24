// Складът в буса (docs/spec/magazzino-furgone.md) — транзакциите. Правилата са
// чисти в `furgone.ts`. Наличността (централна и в буса) се движи САМО тук и в
// материалите на рапорта, винаги с условен UPDATE и движение в същата
// транзакция; одитът — в нея.

import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ErroreHttp, type Sessione } from "@/lib/auth";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import {
  erroreTrasferimento,
  normalizzaBarcode,
  puoMovimentareFurgone,
  rettificaInventario,
  sottoSogliaFurgone,
} from "@/lib/furgone";

type Db = Prisma.TransactionClient | typeof prisma;

/** Служителят, който е този акаунт (`users.dipendenteId`), или `null`. */
export async function dipendenteDellaSessione(
  s: Sessione,
  db: Db = prisma,
): Promise<string | null> {
  const u = await db.user.findFirst({
    where: { id: s.sub },
    select: { dipendenteId: true },
  });
  return u?.dipendenteId ?? null;
}

async function furgoneDellaFirma(db: Db, s: Sessione, id: string) {
  const m = await db.automezzo.findFirst({
    where: { id, ...filtroTenant(s) },
    select: { id: true, targa: true, conducenteId: true, attivo: true },
  });
  if (!m) throw new ErroreHttp(404, "Furgone non trovato");
  return m;
}

async function verificaAccesso(
  tx: Prisma.TransactionClient,
  s: Sessione,
  m: { conducenteId: string | null; attivo: boolean },
) {
  const dip = await dipendenteDellaSessione(s, tx);
  if (!puoMovimentareFurgone(s.ruolo, dip, m))
    throw new ErroreHttp(
      403,
      "Il tecnico movimenta solo il furgone di cui è conducente",
    );
  if (!m.attivo) throw new ErroreHttp(409, "Furgone non attivo");
}

async function articoloDellaFirma(db: Db, s: Sessione, id: string) {
  const a = await db.articoloMagazzino.findFirst({
    where: { id, ...filtroTenant(s) },
    select: { id: true, codice: true, nome: true, quantita: true },
  });
  if (!a) throw new ErroreHttp(404, "Articolo non trovato");
  return a;
}

/**
 * Редът на наличността в буса — създава се с нула, ако го няма. INSERT … ON
 * CONFLICT, а не `upsert`: два едновременни първи товара иначе се сблъскват
 * в уникалния индекс и единият пада с 500.
 */
export async function assicuraGiacenza(
  tx: Prisma.TransactionClient,
  s: Sessione,
  automezzoId: string,
  articoloId: string,
) {
  const { tenantId } = tenantDiCreazione(s);
  await tx.$executeRaw`
    INSERT INTO "giacenze_automezzo" ("id", "automezzoId", "articoloId", "quantita", "tenantId", "createdAt", "updatedAt")
    VALUES (gen_random_uuid(), ${automezzoId}::uuid, ${articoloId}::uuid, 0, ${tenantId}::uuid, now(), now())
    ON CONFLICT ("automezzoId", "articoloId") DO NOTHING`;
}

/** Условно изписване от буса: `true`, ако е стигнало (две едновременни — без минус). */
export async function preleva(
  tx: Prisma.TransactionClient,
  automezzoId: string,
  articoloId: string,
  quantita: number,
): Promise<boolean> {
  const upd = await tx.giacenzaAutomezzo.updateMany({
    where: { automezzoId, articoloId, quantita: { gte: quantita } },
    data: { quantita: { decrement: quantita } },
  });
  return upd.count === 1;
}

export type Verso = "CARICO" | "SCARICO";

/**
 * Т. 1: централен ↔ бус. Двете движения (USCITA в източника, ENTRATA в целта)
 * — в ЕДНА транзакция, с общ `trasferimentoId`.
 */
export async function trasferisci(
  s: Sessione,
  automezzoId: string,
  d: {
    articoloId: string;
    quantita: number;
    verso: Verso;
    nota?: string | null;
  },
) {
  return prisma.$transaction(async (tx) => {
    const m = await furgoneDellaFirma(tx, s, automezzoId);
    await verificaAccesso(tx, s, m);
    const a = await articoloDellaFirma(tx, s, d.articoloId);
    await assicuraGiacenza(tx, s, m.id, a.id);
    // ЕДИН ред на заключване и в двете посоки: първо редът в буса, после
    // централният. Обратният ред при CARICO срещу SCARICO даваше deadlock
    // (40P01 → 500); INSERT … ON CONFLICT DO NOTHING не заключва нищо.
    const [g] = await tx.$queryRaw<{ quantita: number }[]>`
      SELECT "quantita" FROM "giacenze_automezzo"
      WHERE "automezzoId" = ${m.id}::uuid AND "articoloId" = ${a.id}::uuid
      FOR UPDATE`;
    const carico = d.verso === "CARICO";
    const err = erroreTrasferimento(
      d.quantita,
      carico ? a.quantita : g.quantita,
    );
    if (err === "Quantità non valida") throw new ErroreHttp(400, err);

    if (carico) {
      const upd = await tx.articoloMagazzino.updateMany({
        where: { id: a.id, quantita: { gte: d.quantita } },
        data: { quantita: { decrement: d.quantita } },
      });
      if (upd.count === 0)
        throw new ErroreHttp(
          409,
          `Giacenza insufficiente in magazzino per ${a.codice}: disponibili ${a.quantita}`,
        );
      await tx.giacenzaAutomezzo.update({
        where: {
          automezzoId_articoloId: { automezzoId: m.id, articoloId: a.id },
        },
        data: { quantita: { increment: d.quantita } },
      });
    } else {
      if (!(await preleva(tx, m.id, a.id, d.quantita)))
        throw new ErroreHttp(
          409,
          `Giacenza insufficiente nel furgone ${m.targa} per ${a.codice}: disponibili ${g.quantita}`,
        );
      await tx.articoloMagazzino.update({
        where: { id: a.id },
        data: { quantita: { increment: d.quantita } },
      });
    }

    const trasferimentoId = randomUUID();
    const nota =
      `${carico ? "Carico" : "Scarico"} furgone ${m.targa}` +
      (d.nota ? ` — ${d.nota}` : "");
    const comune = {
      articoloId: a.id,
      quantita: d.quantita,
      trasferimentoId,
      nota,
      ...tenantDiCreazione(s),
    };
    await tx.movimentoMagazzino.createMany({
      data: [
        { ...comune, tipo: "USCITA", automezzoId: carico ? null : m.id },
        { ...comune, tipo: "ENTRATA", automezzoId: carico ? m.id : null },
      ],
    });
    await scriviAudit(
      {
        azione: "CREATE",
        entita: "movimenti_magazzino",
        entitaId: trasferimentoId,
        dettagli: {
          trasferimento: d.verso,
          furgone: m.targa,
          articolo: a.codice,
          quantita: d.quantita,
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return { trasferimentoId };
  });
}

/** Т. 2: преброеното → RETTIFICA с разликата; нула → нищо не се пише. */
export async function inventario(
  s: Sessione,
  automezzoId: string,
  d: { articoloId: string; contato: number; motivo: string },
) {
  return prisma.$transaction(async (tx) => {
    const m = await furgoneDellaFirma(tx, s, automezzoId);
    await verificaAccesso(tx, s, m);
    const a = await articoloDellaFirma(tx, s, d.articoloId);
    await assicuraGiacenza(tx, s, m.id, a.id);
    // Ключалката на реда: трансфер по време на броенето чака, иначе
    // корекцията се смята върху снимка, която той току-що е сменил.
    const [riga] = await tx.$queryRaw<{ quantita: number }[]>`
      SELECT "quantita" FROM "giacenze_automezzo"
      WHERE "automezzoId" = ${m.id}::uuid AND "articoloId" = ${a.id}::uuid
      FOR UPDATE`;
    let rettifica: number;
    try {
      rettifica = rettificaInventario(riga.quantita, d.contato);
    } catch (e) {
      throw new ErroreHttp(400, (e as Error).message);
    }
    if (rettifica === 0) return { rettifica };
    await tx.giacenzaAutomezzo.update({
      where: {
        automezzoId_articoloId: { automezzoId: m.id, articoloId: a.id },
      },
      data: { quantita: d.contato },
    });
    await tx.movimentoMagazzino.create({
      data: {
        articoloId: a.id,
        tipo: "RETTIFICA",
        quantita: rettifica,
        automezzoId: m.id,
        nota: `Inventario furgone ${m.targa}: ${d.motivo}`,
        ...tenantDiCreazione(s),
      },
    });
    await scriviAudit(
      {
        azione: "UPDATE",
        entita: "giacenze_automezzo",
        entitaId: m.id,
        dettagli: {
          valori: {
            quantita: { da: String(riga.quantita), a: String(d.contato) },
          },
          furgone: m.targa,
          articolo: a.codice,
          motivo: d.motivo,
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return { rettifica };
  });
}

/** Минимумът ЗА БУСА (или `null` — без минимум). */
export async function impostaSoglia(
  s: Sessione,
  automezzoId: string,
  d: { articoloId: string; sogliaMinima: number | null },
) {
  return prisma.$transaction(async (tx) => {
    const m = await furgoneDellaFirma(tx, s, automezzoId);
    await verificaAccesso(tx, s, m);
    const a = await articoloDellaFirma(tx, s, d.articoloId);
    await assicuraGiacenza(tx, s, m.id, a.id);
    const g = await tx.giacenzaAutomezzo.update({
      where: {
        automezzoId_articoloId: { automezzoId: m.id, articoloId: a.id },
      },
      data: { sogliaMinima: d.sogliaMinima },
      select: { quantita: true, sogliaMinima: true },
    });
    await scriviAudit(
      {
        azione: "UPDATE",
        entita: "giacenze_automezzo",
        entitaId: m.id,
        dettagli: {
          valori: { sogliaMinima: { a: String(d.sogliaMinima ?? "") } },
          furgone: m.targa,
          articolo: a.codice,
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return g;
  });
}

/** Бусът с наличностите (редове с количество или със зададен минимум). */
export async function leggiFurgone(s: Sessione, automezzoId: string) {
  const m = await prisma.automezzo.findFirst({
    where: { id: automezzoId, ...filtroTenant(s) },
    select: {
      id: true,
      targa: true,
      marca: true,
      modello: true,
      attivo: true,
      conducente: { select: { nome: true, cognome: true } },
    },
  });
  if (!m) throw new ErroreHttp(404, "Furgone non trovato");
  const giacenze = await prisma.giacenzaAutomezzo.findMany({
    where: {
      automezzoId: m.id,
      ...filtroTenant(s),
      OR: [{ quantita: { gt: 0 } }, { sogliaMinima: { not: null } }],
    },
    include: {
      articolo: { select: { codice: true, nome: true, barcode: true } },
    },
    orderBy: { articolo: { codice: "asc" } },
  });
  return {
    automezzo: m,
    righe: giacenze.map((g) => ({
      articoloId: g.articoloId,
      codice: g.articolo.codice,
      nome: g.articolo.nome,
      barcode: g.articolo.barcode,
      quantita: g.quantita,
      sogliaMinima: g.sogliaMinima,
      sottoSoglia: sottoSogliaFurgone(g.quantita, g.sogliaMinima),
    })),
  };
}

/**
 * Бусът на влезлия: служителят на акаунта е шофьорът му. Без бус — празен
 * отговор (200), не грешка: „нямаш бус“ е състояние, табът в менюто не бива
 * да изглежда счупен за офиса.
 */
export async function furgoneMio(s: Sessione) {
  const dip = await dipendenteDellaSessione(s);
  const m = dip
    ? await prisma.automezzo.findFirst({
        where: { conducenteId: dip, ...filtroTenant(s) },
        select: { id: true },
      })
    : null;
  if (!m) return { automezzo: null, righe: [] };
  return leggiFurgone(s, m.id);
}

/** Списъкът на бусовете с обобщение на наличността. */
export async function elencoFurgoni(s: Sessione) {
  const furgoni = await prisma.automezzo.findMany({
    where: { ...filtroTenant(s), attivo: true },
    select: {
      id: true,
      targa: true,
      marca: true,
      modello: true,
      conducente: { select: { nome: true, cognome: true } },
      giacenze: { select: { quantita: true, sogliaMinima: true } },
    },
    orderBy: { targa: "asc" },
  });
  return furgoni.map(({ giacenze, ...m }) => ({
    ...m,
    articoli: giacenze.filter((g) => g.quantita > 0).length,
    pezzi: giacenze.reduce((n, g) => n + g.quantita, 0),
    sottoSoglia: giacenze.filter((g) =>
      sottoSogliaFurgone(g.quantita, g.sogliaMinima),
    ).length,
  }));
}

/** Къде е артикулът: централният склад и бусовете (показва се, не се пази). */
export async function distribuzione(s: Sessione, articoloId: string) {
  const a = await articoloDellaFirma(prisma, s, articoloId);
  const g = await prisma.giacenzaAutomezzo.findMany({
    where: { articoloId: a.id, quantita: { gt: 0 }, ...filtroTenant(s) },
    select: {
      automezzoId: true,
      quantita: true,
      automezzo: { select: { targa: true } },
    },
    orderBy: { automezzo: { targa: "asc" } },
  });
  return {
    articolo: { id: a.id, codice: a.codice, nome: a.nome },
    centrale: a.quantita,
    furgoni: g.map((x) => ({
      automezzoId: x.automezzoId,
      targa: x.automezzo.targa,
      quantita: x.quantita,
    })),
  };
}

/** Т. 4: по баркод, после по код — само във фирмата. */
export async function articoloPerCodice(s: Sessione, valore: string) {
  const v = normalizzaBarcode(valore);
  if (!v) throw new ErroreHttp(400, "Codice non valido");
  const sel = {
    id: true,
    codice: true,
    nome: true,
    barcode: true,
    quantita: true,
  } as const;
  // Баркодът не е уникален в схемата: два артикула с един код → 409, не
  // случаен избор (следващото „Carica“ би отишло към чужд артикул).
  const perBarcode = await prisma.articoloMagazzino.findMany({
    where: { barcode: { equals: v, mode: "insensitive" }, ...filtroTenant(s) },
    select: sel,
    take: 2,
  });
  if (perBarcode.length > 1)
    throw new ErroreHttp(
      409,
      `Codice a barre ambiguo: ${perBarcode.map((x) => x.codice).join(", ")} — cercare per codice articolo`,
    );
  const a =
    perBarcode[0] ??
    (await prisma.articoloMagazzino.findFirst({
      where: { codice: { equals: v, mode: "insensitive" }, ...filtroTenant(s) },
      select: sel,
    }));
  if (!a) throw new ErroreHttp(404, "Articolo non trovato");
  return a;
}
