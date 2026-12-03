// PDF на отчета — техникът го показва за подпис и го оставя на клиента.
//
// Подписаният излиза САМО с непокътнат печат (docs/spec/rapporto-intervento.md, т. 8): ред, сменен в базата след
// подписа, не дава документ, който изглежда подписан. В лога — само кодът (заявката носи своя req_id).
import { prisma } from "@/lib/prisma";
import { gestito, errore } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { log } from "@/lib/log";
import { generaPdf } from "@/lib/pdf/documento";
import { pdfRapportino } from "@/lib/pdf/carica";
import { rispostaPdf } from "@/lib/pdf/risposta";
import { statoSigilloDi } from "@/lib/rapporto/conferma-db";

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const r = await prisma.rapportino.findFirst({
    where: { id, ...filtroTenant(s) },
  });
  if (!r) return errore(404, "Rapportino non trovato");
  const stato = await statoSigilloDi(r);
  if (stato === "non_corrisponde") {
    log.warn("rapportino: sigillo non corrispondente", {
      err_codice: "sigillo_non_corrisponde",
    });
    return errore(
      409,
      "Il sigillo non corrisponde: il rapportino è stato modificato dopo la firma",
    );
  }
  const doc = await pdfRapportino(id, s.tenantId ?? null, stato);
  if (!doc) return errore(404, "Rapportino non trovato");
  return rispostaPdf(await generaPdf(doc), `${doc.numero}.pdf`);
});
