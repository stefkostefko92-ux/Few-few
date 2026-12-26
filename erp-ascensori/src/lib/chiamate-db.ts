// Повиквания — подредбата към базата. Решенията са в `chiamate.ts` (чисти,
// тествани); тук остават заявките, мерени от `tests/integration/chiamate.int`.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Sessione } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { conNumero, PREFISSI } from "@/lib/numerazione";
import {
  reperibileAl,
  suggerisciTecnico,
  type TipoChiamata,
  type CanaleChiamata,
  type Suggerimento,
} from "@/lib/chiamate";
import { impostazioniAvvisi, accoda } from "@/lib/notifiche/coda";
import {
  modelloChiamataNuova,
  modelloChiamataAssegnata,
} from "@/lib/notifiche/modelli";
import { TIPO_CHIAMATA_LABEL, etichetta } from "@/lib/enum-labels";
import { basePubblica } from "@/lib/qr";

type Db = Prisma.TransactionClient | typeof prisma;

/** Дежурният в момента `ora` за фирмата `tenantId`. */
export async function reperibileOra(
  tenantId: string | null,
  ora: Date,
  db: Db = prisma,
): Promise<{ dipendenteId: string; nome: string; fine: Date } | null> {
  // Само смените, които могат да покриват момента: начало преди него, край
  // след него. Застъпване няма (422 при запис), значи е най-много една.
  const turni = await db.turnoReperibilita.findMany({
    where: { tenantId, inizio: { lte: ora }, fine: { gt: ora } },
    include: { dipendente: { select: { nome: true, cognome: true } } },
    take: 2,
  });
  const id = reperibileAl(turni, ora);
  const t = turni.find((x) => x.dipendenteId === id);
  return t
    ? {
        dipendenteId: t.dipendenteId,
        nome: `${t.dipendente.nome} ${t.dipendente.cognome}`,
        fine: t.fine,
      }
    : null;
}

/** Предложението за техник по правило 4 — с име за бутона. */
export async function suggerimentoPer(
  s: Sessione,
  c: { tipo: TipoChiamata; impiantoId: string | null },
  ora = new Date(),
): Promise<(Suggerimento & { nome: string }) | null> {
  const [rep, assegnazioni] = await Promise.all([
    reperibileOra(s.tenantId ?? null, ora),
    c.impiantoId
      ? prisma.assegnazioneTecnico.findMany({
          where: {
            impiantoId: c.impiantoId,
            attiva: true,
            ...filtroTenant(s),
            dipendente: { attivo: true },
          },
          include: { dipendente: { select: { nome: true, cognome: true } } },
          orderBy: { dataInizio: "asc" },
        })
      : Promise.resolve([]),
  ]);
  const sug = suggerisciTecnico({
    tipo: c.tipo,
    ora,
    reperibile: rep?.dipendenteId ?? null,
    assegnati: assegnazioni.map((a) => a.dipendenteId),
  });
  if (!sug) return null;
  const nome =
    sug.motivo === "reperibile"
      ? rep!.nome
      : (() => {
          const a = assegnazioni.find(
            (x) => x.dipendenteId === sug.dipendenteId,
          )!;
          return `${a.dipendente.nome} ${a.dipendente.cognome}`;
        })();
  return { ...sug, nome };
}

export interface NuovaChiamata {
  canale: CanaleChiamata;
  tipo: TipoChiamata;
  ricevutaAt?: Date;
  impiantoId?: string | null;
  descrizione?: string | null;
  nomeChiamante?: string | null;
  telefonoChiamante?: string | null;
  codicePubblico?: string | null;
  registrataDa?: string | null;
}

/** Записва повикването с номер по фирма (`CH-<година>-<NNNN>`). */
export function creaChiamata(tenantId: string | null, d: NuovaChiamata) {
  return conNumero("chiamata", PREFISSI.chiamata, tenantId, (numero) =>
    prisma.chiamata.create({
      data: {
        numero,
        canale: d.canale,
        tipo: d.tipo,
        ricevutaAt: d.ricevutaAt ?? new Date(),
        impiantoId: d.impiantoId ?? undefined,
        descrizione: d.descrizione ?? undefined,
        nomeChiamante: d.nomeChiamante ?? undefined,
        telefonoChiamante: d.telefonoChiamante ?? undefined,
        codicePubblico: d.codicePubblico ?? undefined,
        registrataDa: d.registrataDa ?? undefined,
        tenantId,
      },
      select: { id: true, numero: true },
    }),
  );
}

/**
 * Писмо до офиса за нов сигнал от QR. Грешка тук НЕ проваля сигнала: живущият
 * вече е подал, а опашката се пълни от автоматизма — пощата не решава дали
 * сигналът съществува.
 */
export async function avvisaUfficio(
  tenantId: string | null,
  c: { id: string; numero: string; tipo: TipoChiamata },
  matricola: string,
): Promise<void> {
  const imp = await impostazioniAvvisi(tenantId, new Map());
  await accoda(
    [
      modelloChiamataNuova({
        chiamataId: c.id,
        numero: c.numero,
        matricola,
        tipo: etichetta(TIPO_CHIAMATA_LABEL, c.tipo),
        appUrl: basePubblica(),
      }),
    ],
    tenantId,
    imp,
  );
}

/** Писмо до техника, ако има имейл. Не за всички адреси на фирмата. */
export async function avvisaTecnico(
  tenantId: string | null,
  tecnicoId: string,
  o: { id: string; numero: string },
  c: { tipo: TipoChiamata; matricola: string | null },
): Promise<void> {
  // Изключените известия на фирмата важат и тук: „ние не пращаме поща" е
  // решение на фирмата, не на модула.
  const imp = await impostazioniAvvisi(tenantId, new Map());
  if (!imp.attivi) return;
  const t = await prisma.dipendente.findFirst({
    where: { id: tecnicoId, tenantId },
    select: { email: true },
  });
  if (!t?.email) return;
  await accoda(
    [
      modelloChiamataAssegnata({
        ordineId: o.id,
        numeroOrdine: o.numero,
        matricola: c.matricola,
        tipo: etichetta(TIPO_CHIAMATA_LABEL, c.tipo),
        appUrl: basePubblica(),
      }),
    ],
    tenantId,
    { attivi: true, destinatari: [t.email] },
  );
}
