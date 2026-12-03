// „Firma e conferma“ — едно действие за двата подписа и печата (docs/spec/rapporto-intervento.md, т. 1–6, 10).
//
// GET дава прегледа: редът (без образите на подписите), снимката на показаното и отпечатъка. Браузърът смята
// отпечатъка САМ от същото съдържание (същият модул) и праща него — сървърът подписва само при съвпадение.
// POST записва всичко с ЕДИН условен UPDATE: подписите, хешовете им, снимката, отпечатъка, печата и кой е потвърдил.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { validaFirma } from "@/lib/firma";
import { leggiFirmaPng } from "@/lib/rapporto/firma-pixel";
import { istantaneaDa } from "@/lib/rapporto/conferma";
import {
  chiaviSigillo,
  datiSigilloDi,
  dimenticaKid,
  firmaDisattivata,
  includeRapporto,
  statoSigilloDi,
} from "@/lib/rapporto/conferma-db";
import {
  ETICHETTA,
  contenutoDaRiga,
  improntaContenuto,
  type Istantanea,
} from "@/lib/rapporto/impronta";
import { kidDi, sigilloDi } from "@/lib/rapporto/sigillo";

const schemaConferma = z.object({
  impronta: z.string().regex(/^[0-9a-f]{64}$/, "Impronta non valida"),
  /** Версията, която човекът е видял; от опашката може да липсва — тогава решава отпечатъкът (т. 10). */
  updatedAt: z.string().datetime({ offset: true }).nullish(),
  firmaTecnico: z.string().max(700_000),
  firmaTecnicoNome: z.string().trim().min(1).max(120),
  firmaCliente: z.string().max(700_000),
  firmatarioNome: z.string().trim().min(1).max(200),
  firmatarioRuolo: z.string().trim().max(200).nullish(),
});

const GIA_USATA = "Firma già usata: far firmare di nuovo";

/** Хешът на нарисуваното — или 400 с причината. */
function hashFirma(dataUrl: string, chi: string): string {
  const v = validaFirma(dataUrl);
  if (!v.valida) throw new ErroreHttp(400, `${chi}: ${v.errore}`);
  const p = leggiFirmaPng(
    Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"),
  );
  if (!p.ok) throw new ErroreHttp(400, `${chi}: ${p.errore}`);
  return p.hash;
}

/** Редът без образите на подписите — те не трябват за прегледа и тежат. */
function senzaFirme<T extends { firmaCliente: unknown; firmaTecnico: unknown }>(
  r: T,
): Omit<T, "firmaCliente" | "firmaTecnico"> {
  const resto: Partial<T> = { ...r };
  delete resto.firmaCliente;
  delete resto.firmaTecnico;
  return resto as Omit<T, "firmaCliente" | "firmaTecnico">;
}

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const r = await prisma.rapportino.findFirst({
    where: { id, ...filtroTenant(s) },
    include: includeRapporto,
  });
  if (!r) throw new ErroreHttp(404, "Rapportino non trovato");
  const confermato = !!r.confermatoAt && !!r.istantanea;
  const istantanea = confermato
    ? (r.istantanea as unknown as Istantanea)
    : istantaneaDa(r, null);
  return ok({
    rapportino: senzaFirme(r),
    istantanea,
    impronta: confermato
      ? r.impronta
      : await improntaContenuto(contenutoDaRiga(r, istantanea)),
    statoSigillo: await statoSigilloDi(r),
    firmaDisattivata: await firmaDisattivata(),
  });
});

export const POST = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  // Суровият `::uuid` по-долу би гърмял с 500 на невалиден низ.
  if (!z.string().uuid().safeParse(id).success)
    throw new ErroreHttp(400, "Identificativo del rapportino non valido");
  const b = await corpoValidato(req, schemaConferma);
  const hashTecnico = hashFirma(b.firmaTecnico, "Firma del tecnico");
  const hashCliente = hashFirma(b.firmaCliente, "Firma del cliente");

  const motivo = await firmaDisattivata();
  const chiave = chiaviSigillo().attuale;
  if (motivo || !chiave)
    throw new ErroreHttp(
      503,
      "Firma non disponibile: la chiave del sigillo non è configurata sul server",
    );

  const esito = await prisma.$transaction(async (tx) => {
    // Версията се чете под заключване: подпис и промяна не могат да се разминат (т. 10).
    await tx.$executeRaw`SELECT 1 FROM rapportini WHERE id = ${id}::uuid FOR UPDATE`;
    const r = await tx.rapportino.findFirst({
      where: { id, ...filtroTenant(s) },
      include: includeRapporto,
    });
    if (!r) throw new ErroreHttp(404, "Rapportino non trovato");

    // Първо повторът (загубен отговор): същите подписи и същият отпечатък → 200, нищо ново.
    if (r.confermatoAt) {
      if (
        r.firmaTecnicoHash === hashTecnico &&
        r.firmaClienteHash === hashCliente &&
        r.impronta === b.impronta
      )
        return { replay: true };
      throw new ErroreHttp(409, "Rapportino già firmato e confermato");
    }
    if (r.firmatoAt)
      throw new ErroreHttp(409, "Rapportino già firmato prima del sigillo");
    if (b.updatedAt && r.updatedAt.getTime() !== Date.parse(b.updatedAt))
      throw new ErroreHttp(
        409,
        "Il rapportino è stato modificato nel frattempo: ricontrollarlo prima di firmare",
      );
    if (!r.statoPartenza)
      throw new ErroreHttp(
        422,
        "Indicare lo stato dell'impianto alla partenza prima di firmare",
      );
    if (hashTecnico === hashCliente) throw new ErroreHttp(422, GIA_USATA);

    const istantanea = istantaneaDa(r, b.firmatarioRuolo);
    const impronta = await improntaContenuto(contenutoDaRiga(r, istantanea));
    if (impronta !== b.impronta)
      throw new ErroreHttp(
        422,
        "Il rapportino è cambiato rispetto a quello mostrato: ricontrollarlo e firmare di nuovo",
        "impronta_diversa",
      );

    // Подпис, вече положен на КОЙ ДА Е рапорт, в коя да е фирма (F9): заключено, за да не минат два едновременно.
    // Отговорът не казва къде е намерен.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"erp/rapporto/firme"}, 0))`;
    const hash = [hashTecnico, hashCliente];
    const usata = await tx.rapportino.findFirst({
      where: {
        OR: [
          { firmaTecnicoHash: { in: hash } },
          { firmaClienteHash: { in: hash } },
        ],
      },
      select: { id: true },
    });
    if (usata) throw new ErroreHttp(422, GIA_USATA);

    const confermatoAt = new Date();
    const campi = {
      numero: r.numero,
      firmaTecnicoHash: hashTecnico,
      firmaClienteHash: hashCliente,
      firmaTecnicoNome: b.firmaTecnicoNome,
      firmatarioNome: b.firmatarioNome,
      confermatoDa: s.sub,
    };
    const upd = await tx.rapportino.updateMany({
      where: {
        id,
        confermatoAt: null,
        firmatoAt: null,
        updatedAt: r.updatedAt,
      },
      data: {
        ...campi,
        firmaTecnico: b.firmaTecnico,
        firmaCliente: b.firmaCliente,
        firmatarioRuolo: istantanea.ruoloFirmatario,
        istantanea: istantanea as object,
        impronta,
        sigillo: sigilloDi(
          chiave,
          datiSigilloDi(campi, impronta, confermatoAt, confermatoAt),
        ),
        sigilloKid: kidDi(chiave),
        etichettaSigillo: ETICHETTA,
        confermatoAt,
        firmatoAt: confermatoAt,
      },
    });
    if (upd.count === 0)
      throw new ErroreHttp(409, "Rapportino modificato nel frattempo");
    // Първият печат с нов ключ: проверката „ключът познава печатите“ трябва да го види веднага.
    dimenticaKid();

    await scriviAudit(
      {
        azione: "STATE_CHANGE",
        entita: "rapportini",
        entitaId: id,
        // Отпечатъкът, не подписите: той казва КАКВО е потвърдено.
        dettagli: { valori: { confermato: { a: impronta } } },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return { replay: false };
  });

  const r = await prisma.rapportino.findUniqueOrThrow({
    where: { id },
    select: {
      id: true,
      numero: true,
      impronta: true,
      confermatoAt: true,
      firmatarioNome: true,
      firmaTecnicoNome: true,
    },
  });
  return ok({ ...r, replay: esito.replay });
});
