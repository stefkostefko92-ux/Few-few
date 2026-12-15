import type { PrismaClient } from '@prisma/client';
import { closeSessions } from './devices.js';
import { stopGpsExpired } from './stop-gps.js';

/** Периодичните задачи на worker-а: самозатваряне на сесии и срокове за съхранение (SPEC инв. 13, 17). */

const DAY_MS = 86_400_000;

/** Сесия без „Край“ се затваря сама след maxSessionHours на профила (по подразбиране 14). */
export async function closeStaleSessions(db: PrismaClient, now: Date): Promise<number> {
  const open = await db.trackingSession.findMany({
    where: { endedAt: null },
    select: { id: true, startedAt: true, company: { select: { compliance: true } } },
  });
  const stale = open.filter((s) => {
    const hours = s.company.compliance?.maxSessionHours ?? 14;
    return now.getTime() - s.startedAt.getTime() >= hours * 3_600_000;
  });
  if (!stale.length) return 0;
  return closeSessions(db, { id: { in: stale.map((s) => s.id) } }, now, 'AUTO_TIMEOUT');
}

/** Трие по срока, записан във всеки ред — удължен срок не важи назад. */
export async function purgeExpired(db: PrismaClient, now: Date): Promise<Record<string, number>> {
  const [
    positions,
    syncOps,
    codes,
    tokens,
    messages,
    shiftPunches,
    workAdjustments,
    workMonths,
    otherEmployerWeeks,
    absences,
    trasfertaCorrections,
    memberInvites,
    acceptances,
    noticeDeliveries,
    vehicleTxs,
    vehicleTxImports,
    webhookDeliveries,
    stopGps,
  ] = await db.$transaction([
    db.positionSample.deleteMany({ where: { purgeAt: { lt: now } } }),
    db.syncOp.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 30 * DAY_MS) } } }),
    db.activationCode.deleteMany({
      where: { expiresAt: { lt: new Date(now.getTime() - 7 * DAY_MS) } },
    }),
    db.refreshToken.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.message.deleteMany({ where: { purgeAt: { lt: now } } }),
    // Часовете за заплатите: краят на месеца + 5 години (SPEC инв. 91); снимките падат с месеца.
    db.shiftPunch.deleteMany({ where: { purgeAt: { lt: now } } }),
    db.workAdjustment.deleteMany({ where: { purgeAt: { lt: now } } }),
    db.workMonth.deleteMany({ where: { purgeAt: { lt: now } } }),
    db.otherEmployerWeek.deleteMany({ where: { purgeAt: { lt: now } } }),
    // Отсъствията: краят на месеца на последния ден + 5 години (SPEC инв. 92).
    db.absence.deleteMany({ where: { purgeAt: { lt: now } } }),
    // Поправките на командировките: краят на месеца + 5 години (SPEC инв. 93).
    db.trasfertaCorrection.deleteMany({ where: { purgeAt: { lt: now } } }),
    // Неприетите покани за членство: 14 дни (SPEC инв. 44).
    db.memberInvite.deleteMany({ where: { expiresAt: { lt: now } } }),
    // Доказателствата за приемане на договора: 5 години след изтриването на фирмата (условия т. 9.2).
    db.contractAcceptance.deleteMany({ where: { purgeAt: { lt: now } } }),
    // Доказателствата за известията по т. 8.2: също 5 години след изтриването (т. 9.2; SPEC инв. 110).
    db.contractNoticeDelivery.deleteMany({ where: { purgeAt: { lt: now } } }),
    // Картите за гориво и пътните такси: краят на годината на транзакцията + 5 години (SPEC инв. 103).
    db.vehicleTx.deleteMany({ where: { purgeAt: { lt: now } } }),
    // Вносът без транзакции (изтекли са): след ден, за да не се хване внос, чиито редове още се пишат.
    db.vehicleTxImport.deleteMany({
      where: { tx: { none: {} }, createdAt: { lt: new Date(now.getTime() - DAY_MS) } },
    }),
    // Доставките на уебхуците: 30 дни след създаването (SPEC инв. 105).
    db.webhookDelivery.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - 30 * DAY_MS) } },
    }),
    // ETA и пристигането в зоната: спирката не чака, курсът е приключил или срокът на позицията е минал (инв. 107).
    db.stopGps.deleteMany({ where: stopGpsExpired(now) }),
  ]);
  return {
    positions: positions.count,
    syncOps: syncOps.count,
    activationCodes: codes.count,
    refreshTokens: tokens.count,
    messages: messages.count,
    shiftPunches: shiftPunches.count,
    workAdjustments: workAdjustments.count,
    workMonths: workMonths.count,
    otherEmployerWeeks: otherEmployerWeeks.count,
    absences: absences.count,
    trasfertaCorrections: trasfertaCorrections.count,
    memberInvites: memberInvites.count,
    contractAcceptances: acceptances.count,
    contractNoticeDeliveries: noticeDeliveries.count,
    vehicleTxs: vehicleTxs.count,
    vehicleTxImports: vehicleTxImports.count,
    webhookDeliveries: webhookDeliveries.count,
    stopGps: stopGps.count,
  };
}
