import { prisma } from "@aso/db";
import { logger } from "../logger.js";

/**
 * Срокове за съхранение (политиката за поверителност, раздел 5). Обещаният
 * срок трябва да се спазва от кода (чл. 5, пар. 1, б. „д“ GDPR), затова
 * изтриването е тук, а текстът на политиката сочи тези стойности.
 */
export const RETENTION_DAYS = {
  /** Прочетени известия. */
  notificationsRead: 90,
  /** Приключени (RESOLVED/DISMISSED) доклади за чата, от подаването. */
  chatReportsClosed: 365,
  /** Отхвърлени сигнали за колюзия, от прегледа. */
  collusionDismissed: 183,
  /** Потвърдени сигнали за колюзия, от решението. */
  collusionConfirmed: 730,
  /** Журналът на действията на екипа. */
  adminAudit: 730,
} as const;

const DAY = 86_400_000;
const before = (now: Date, days: number) => new Date(now.getTime() - days * DAY);

export async function pruneRetention(now: Date = new Date()): Promise<Record<string, number>> {
  const [notifications, reports, dismissed, confirmed, audit] = await Promise.all([
    prisma.notification.deleteMany({
      where: { readAt: { not: null, lt: before(now, RETENTION_DAYS.notificationsRead) } },
    }),
    prisma.chatReport.deleteMany({
      where: { status: { in: ["RESOLVED", "DISMISSED"] }, createdAt: { lt: before(now, RETENTION_DAYS.chatReportsClosed) } },
    }),
    prisma.collusionFlag.deleteMany({
      where: { status: "DISMISSED", reviewedAt: { not: null, lt: before(now, RETENTION_DAYS.collusionDismissed) } },
    }),
    prisma.collusionFlag.deleteMany({
      where: { status: "CONFIRMED", reviewedAt: { not: null, lt: before(now, RETENTION_DAYS.collusionConfirmed) } },
    }),
    prisma.adminAudit.deleteMany({ where: { createdAt: { lt: before(now, RETENTION_DAYS.adminAudit) } } }),
  ]);
  const removed = {
    notifications: notifications.count,
    chatReports: reports.count,
    collusionDismissed: dismissed.count,
    collusionConfirmed: confirmed.count,
    adminAudit: audit.count,
  };
  if (Object.values(removed).some((n) => n > 0)) logger.info({ removed }, "retention: pruned expired rows");
  return removed;
}
