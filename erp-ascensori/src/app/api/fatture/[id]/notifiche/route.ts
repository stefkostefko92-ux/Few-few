// Известия от Sistema di Interscambio.
//
// Известието е ДОКАЗАТЕЛСТВОТО. Наша таблица може да твърди каквото си иска —
// при проверка тежи то. Затова известията се вписват и не се менят: няма PUT,
// няма DELETE. Грешно вписано известие се поправя с ново.
//
// Статусът на фактурата се ИЗВЕЖДА от вписаното, а не се задава на ръка. Най-
// важната последица е при отказ (NS): документът се смята за НЕИЗДАДЕН, номерът
// му остава свободен, а срокът за преиздаване със същия номер и дата е 5 дни.

import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { notificaSdiSchema } from "@/lib/entities";
import { registraNotificaSdi } from "@/lib/sdi/notifiche-db";

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("DIREZIONE");
  const { id } = await ctx.params;
  const f = await prisma.fattura.findFirst({
    where: { id, ...filtroTenant(s) },
    select: { id: true },
  });
  if (!f) throw new ErroreHttp(404, "Fattura non trovata");
  const righe = await prisma.notificaSdi.findMany({
    where: { fatturaId: id },
    orderBy: { dataOra: "asc" },
  });
  return ok({ righe });
});

export const POST = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("DIREZIONE");
  const { id } = await ctx.params;
  const data = await corpoValidato(req, notificaSdiSchema);
  // Записът, производният статус, webhook-ът и одитът — в ЕДНА транзакция,
  // същата функция като импорта на квитанциите.
  const { notifica, statoSdi, cambia } = await prisma.$transaction((tx) =>
    registraNotificaSdi(tx, s, id, data),
  );
  return ok({ notifica, statoSdi, cambia }, 201);
});
