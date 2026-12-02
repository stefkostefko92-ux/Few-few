// Отчет по id: четене (с проверката на печата) и промяна ДО подписването.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verificaRiferimenti } from "@/lib/riferimenti";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { dettagliModifica } from "@/lib/audit-dettagli";
import { rapportinoSchema } from "@/lib/entities";
import { rapportinoModificabile } from "@/lib/firma";
import { statoSigilloDi } from "@/lib/rapporto/conferma-db";

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const r = await prisma.rapportino.findFirst({
    where: { id, ...filtroTenant(s) },
    include: {
      tecnico: { select: { nome: true, cognome: true } },
      ordineLavoro: { select: { numero: true, oggetto: true } },
    },
  });
  if (!r) throw new ErroreHttp(404, "Rapportino non trovato");
  // Печатът се проверява при всяко показване (docs/spec/rapporto-intervento.md, т. 8).
  return ok({ ...r, statoSigillo: await statoSigilloDi(r) });
});

export const PUT = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const data = await corpoValidato(req, rapportinoSchema.partial());
  await verificaRiferimenti(s, data);

  const prima = await prisma.rapportino.findFirst({
    where: { id, ...filtroTenant(s) },
  });
  if (!prima) throw new ErroreHttp(404, "Rapportino non trovato");
  // Подписаното не се променя — иначе подписът не доказва нищо.
  if (!rapportinoModificabile(prima.firmatoAt))
    throw new ErroreHttp(409, "Rapportino già firmato: non è più modificabile");

  // Условен запис (docs/spec/rapporto-intervento.md, т. 7 — F5): потвърждение между четенето и записа не бива да
  // остане с друго съдържание под печата. 0 реда — някой е подписал или променил междувременно.
  const { lavori, ...resto } = data;
  const upd = await prisma.rapportino.updateMany({
    where: {
      id,
      ...filtroTenant(s),
      firmatoAt: null,
      confermatoAt: null,
      updatedAt: prima.updatedAt,
    },
    data: {
      ...resto,
      ...(lavori !== undefined ? { lavori: lavori ?? Prisma.DbNull } : {}),
    },
  });
  if (upd.count === 0)
    throw new ErroreHttp(
      409,
      "Rapportino firmato o modificato nel frattempo: ricaricare la pagina",
    );
  const dopo = await prisma.rapportino.findUniqueOrThrow({ where: { id } });
  await scriviAudit({
    azione: "UPDATE",
    entita: "rapportini",
    entitaId: id,
    dettagli: dettagliModifica(prima, { ...prima, ...data }),
    utenteId: s.sub,
    tenantId: s.tenantId,
  });
  return ok(dopo);
});
