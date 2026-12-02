// Публичното одобрение на оферта (docs/spec/approvazione-preventivo.md) —
// без вход, само с ключа от връзката. Решението е еднократно, в една
// транзакция с отпечатъка на съдържанието; IP не се пази.

import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { ErroreHttp } from "@/lib/auth";
import { consenti } from "@/lib/rate-limit";
import { ipClient } from "@/lib/ip-client";
import { scriviAudit } from "@/lib/audit";
import { basePubblica } from "@/lib/qr";
import { accoda, impostazioniAvvisi } from "@/lib/notifiche/coda";
import { modelloPreventivoDeciso } from "@/lib/notifiche/modelli";
import { log, descriviErrore } from "@/lib/log";
import {
  RE_CHIAVE,
  decisioneSchema,
  hashChiave,
  improntaPreventivo,
  linkValido,
} from "@/lib/approvazione";
import { preventivoPerChiave } from "@/lib/approvazione-db";

const NON_TROVATO = "Link non valido o scaduto: contattare l'azienda";
const ORA_MS = 3_600_000;

export const GET = gestito(async (_req, ctx) => {
  const { chiave } = await ctx.params;
  const r = await preventivoPerChiave(chiave);
  if (!r) throw new ErroreHttp(404, NON_TROVATO);
  return ok(r.pubblico);
});

export const POST = gestito(async (req, ctx) => {
  const { chiave } = await ctx.params;
  if (!RE_CHIAVE.test(chiave)) throw new ErroreHttp(404, NON_TROVATO);
  const hash = hashChiave(chiave);
  const ip = ipClient(req.headers);
  if (
    !consenti(`appr:src:${ip}`, 30, ORA_MS) ||
    !consenti(`appr:key:${hash}`, 10, ORA_MS)
  )
    throw new ErroreHttp(429, "Troppi tentativi: riprovare più tardi");
  const d = await corpoValidato(req, decisioneSchema);

  const esito = await prisma.$transaction(async (tx) => {
    // Ключалката ПРЕДИ сверката. Без нея смяна на ред, започнала преди
    // решението (`controllaParent` взема реда, после пише редовете), остава
    // невидима за четенето: отпечатъкът съвпада със СТАРОТО съдържание,
    // условният запис по-долу изчаква ключалката и минава — „одобрено“ върху
    // текст, който администраторът не е видял. С нея четенето вижда
    // потвърденото, а смяна след решението среща статус ≠ INVIATO.
    await tx.$queryRaw`SELECT 1 FROM "preventivi" WHERE "approvazioneTokenHash" = ${hash} FOR UPDATE`;
    const p = await tx.preventivo.findUnique({
      where: { approvazioneTokenHash: hash },
      include: { voci: { orderBy: { ordine: "asc" } } },
    });
    if (!p) throw new ErroreHttp(404, NON_TROVATO);
    if (!linkValido(p.stato, p.approvazioneScadeAt, new Date()))
      throw new ErroreHttp(
        409,
        "Il preventivo non è più decidibile online: contattare l'azienda",
      );
    const impronta = improntaPreventivo(p);
    if (impronta !== d.impronta)
      throw new ErroreHttp(
        409,
        "Il preventivo è stato modificato dopo l'apertura della pagina: ricaricare e verificare",
      );
    const nota = [
      d.nota ?? null,
      d.decisione === "APPROVATO" && d.dataDelibera
        ? `Delibera assembleare del ${d.dataDelibera.toISOString().slice(0, 10)}`
        : null,
    ]
      .filter(Boolean)
      .join(" — ");
    // Условието е в UPDATE-а: две решения в един миг — едно минава.
    const r = await tx.preventivo.updateMany({
      where: { id: p.id, stato: "INVIATO", approvazioneTokenHash: hash },
      data: {
        stato: d.decisione,
        decisoAt: new Date(),
        decisoDa: d.nome,
        decisioneNota: nota || null,
        decisioneImpronta: impronta,
      },
    });
    if (r.count === 0)
      throw new ErroreHttp(409, "Il preventivo è già stato deciso");
    // Одитът пази ФАКТА: преходът, каналът и отпечатъкът. Името е в записа.
    await scriviAudit(
      {
        azione: "STATE_CHANGE",
        entita: "preventivi",
        entitaId: p.id,
        dettagli: {
          da: "INVIATO",
          a: d.decisione,
          canale: "online",
          impronta,
        },
        utenteId: null,
        tenantId: p.tenantId,
      },
      tx,
    );
    return { id: p.id, numero: p.numero, tenantId: p.tenantId };
  });

  const imp = await impostazioniAvvisi(esito.tenantId, new Map());
  await accoda(
    [
      modelloPreventivoDeciso({
        preventivoId: esito.id,
        numero: esito.numero,
        decisione: d.decisione,
        appUrl: basePubblica(),
      }),
    ],
    esito.tenantId,
    imp,
  ).catch((e) => log.warn("avviso decisione non accodato", descriviErrore(e)));
  return ok({ numero: esito.numero, stato: d.decisione });
});
