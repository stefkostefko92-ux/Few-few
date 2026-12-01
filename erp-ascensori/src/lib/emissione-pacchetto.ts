// Издаване на черновите на пакет (docs/spec/canoni-istat.md, част 1).
// Всяка фактура — в СВОЯ транзакция: заключване на реда, проверка за SDI
// ПРЕЗ транзакцията, после общият преход `cambiaStatoFattura`. Една лоша
// фактура не спира останалите; издадените остават издадени.

import { prisma } from "@/lib/prisma";
import { ErroreHttp, type Sessione } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { fatturaPerSdi } from "@/lib/sdi/carica";
import { controllaPerSdi } from "@/lib/sdi/fatturapa";
import { motiviBloccanti } from "@/lib/emissione-regole";
import { cambiaStatoFattura } from "@/lib/fatture-stato";

export type EsitoEmissione =
  | { esito: "emessa"; numero: string }
  | { esito: "scartata"; numero: string; motivi: string[] }
  | { esito: "saltata"; numero: string | null };

export async function emettiUna(
  s: Sessione,
  id: string,
  lotto: string,
): Promise<EsitoEmissione> {
  try {
    return await prisma.$transaction(async (tx) => {
      // Обхватът е преди заключването: познат чужд UUID не заключва чужд ред.
      const nostra = await tx.fattura.findFirst({
        where: { id, ...filtroTenant(s) },
        select: { id: true },
      });
      if (!nostra) return { esito: "saltata", numero: null };
      // Заключването е преди ПРОВЕРКАТА: ред, сменен между проверката и
      // прехода, би бил издаден непроверен.
      await tx.$executeRaw`SELECT 1 FROM "fatture" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const f = await tx.fattura.findFirst({
        where: { id, ...filtroTenant(s) },
        select: {
          numero: true,
          stato: true,
          tipo: true,
          tenantId: true,
          totaleLordo: true,
          condominioId: true,
          contratto: { select: { condominioId: true } },
        },
      });
      if (!f) return { esito: "saltata", numero: null };
      if (f.stato !== "BOZZA" || f.tipo !== "EMESSA")
        return { esito: "saltata", numero: f.numero };
      const motivi = motiviBloccanti(f);
      const sdi = await fatturaPerSdi(id, f.tenantId, undefined, tx);
      if (sdi) motivi.push(...controllaPerSdi(sdi).problemi);
      if (motivi.length) return { esito: "scartata", numero: f.numero, motivi };
      await cambiaStatoFattura(tx, s, id, "EMESSA", lotto);
      return { esito: "emessa", numero: f.numero };
    });
  } catch (e) {
    // Конкурентен преход между четенето и записа — пропусната, не грешка.
    if (e instanceof ErroreHttp && e.status === 409)
      return { esito: "saltata", numero: null };
    throw e;
  }
}
