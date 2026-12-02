// Ordine di lavoro: детайл (със storico) / промяна на полетата (не статуса!) / изтриване.
import { prisma } from "@/lib/prisma";
import { verificaRiferimenti } from "@/lib/riferimenti";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { dettagliModifica, dettagliCancellazione } from "@/lib/audit-dettagli";
import { ordineSchema } from "@/lib/entities";
import { includeDettaglioOrdine as include } from "@/lib/ordini/dettaglio";

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const r = await prisma.ordineLavoro.findFirst({
    where: { id, ...filtroTenant(s) },
    include,
  });
  if (!r) throw new ErroreHttp(404, "Ordine non trovato");
  return ok(r);
});

export const PUT = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const data = await corpoValidato(req, ordineSchema.partial());
  await verificaRiferimenti(s, data);
  const prima = await prisma.ordineLavoro.findFirst({
    where: { id, ...filtroTenant(s) },
  });
  if (!prima) throw new ErroreHttp(404, "Ordine non trovato");
  const dopo = await prisma.ordineLavoro.update({
    where: { id },
    data,
    include,
  });
  await scriviAudit({
    azione: "UPDATE",
    entita: "ordini_lavoro",
    entitaId: id,
    dettagli: dettagliModifica(prima, {
      ...(prima as object),
      ...(data as object),
    }),
    utenteId: s.sub,
    tenantId: s.tenantId,
  });
  return ok(dopo);
});

export const DELETE = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const { id } = await ctx.params;
  const prima = await prisma.ordineLavoro.findFirst({
    where: { id, ...filtroTenant(s) },
  });
  if (!prima) throw new ErroreHttp(404, "Ordine non trovato");
  // Ордин с рапорт не се трие (docs/spec/rapporto-intervento.md, F6): подписаният рапорт не бива да изчезне с него,
  // а материалите му са движили склада. Базата го пази и сама (`ON DELETE RESTRICT`); тук е обяснението за човека.
  const rapportini = await prisma.rapportino.count({
    where: { ordineLavoroId: id, ...filtroTenant(s) },
  });
  if (rapportini > 0)
    throw new ErroreHttp(
      409,
      "L'ordine ha dei rapportini e non si può eliminare: annullalo.",
    );
  await prisma.ordineLavoro.delete({ where: { id } });
  await scriviAudit({
    azione: "DELETE",
    entita: "ordini_lavoro",
    entitaId: id,
    dettagli: dettagliCancellazione(prima),
    utenteId: s.sub,
    tenantId: s.tenantId,
  });
  return ok({ ok: true });
});
