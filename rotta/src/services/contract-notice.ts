import type { PrismaClient } from '@prisma/client';
import { ARCHIVED_CONTRACTS } from '../contract/archive/index.js';
import { CONTRACT_CHANGES, NOTICE_LANGS, type NoticeLang } from '../contract/changes.js';
import { contractNoticeMail } from '../contract/notice-mail.js';
import { addDays, romeDate } from '../domain/deadlines.js';
import type { SendMail } from '../mail/send.js';

/**
 * Известието за нова версия на договора (условия т. 8.2; SPEC инв. 110): писмо до всеки активен OWNER на всяка
 * фирма, на езика му, и доказателство за изпращането (т. 9.2). Изпратеното не се праща втори път; грешките се
 * записват и задачата пада, за да опита пак. Всеки получател има своите 30 дни: писмо, тръгнало късно, носи
 * по-късна дата на влизане в сила.
 */

export const NOTICE_MIN_DAYS = 30;
export const NOTICE_MAX_DAYS = 180;

export class NoticeSendError extends Error {
  override name = 'NoticeSendError';
}

const langOf = (locale: string): NoticeLang =>
  (NOTICE_LANGS as readonly string[]).includes(locale) ? (locale as NoticeLang) : 'it';

/** Предишната версия за линковете в писмото — само ако текстовете ѝ са в архива (иначе адресът дава 404). */
export const archivedVersion = (v: string | null | undefined): string | null =>
  v && v in ARCHIVED_CONTRACTS ? v : null;

/** Датата за получателя: не по-рано от 30 дни след изпращането (т. 8.2), а и не преди тази на известието. */
export function recipientEffectiveOn(noticeOn: string, sentAt: Date): string {
  const earliest = addDays(romeDate(sentAt), NOTICE_MIN_DAYS);
  return earliest > noticeOn ? earliest : noticeOn;
}

export async function sendContractNotice(
  deps: { db: PrismaClient; publicUrl: string; send: SendMail; now?: () => Date },
  noticeId: string,
): Promise<{ sent: number; failed: number }> {
  const notice = await deps.db.contractNotice.findUnique({ where: { id: noticeId } });
  if (!notice) return { sent: 0, failed: 0 };
  const changes = CONTRACT_CHANGES[notice.version];
  if (!changes) throw new NoticeSendError('CHANGES_MISSING');
  const companies = await deps.db.company.findMany({
    select: {
      id: true,
      name: true,
      legalName: true,
      memberships: {
        where: { role: 'OWNER', user: { active: true } },
        select: { user: { select: { id: true, email: true, name: true, locale: true } } },
        orderBy: { createdAt: 'asc' },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  const done = await deps.db.contractNoticeDelivery.findMany({
    where: { noticeId, sentAt: { not: null } },
    select: { companyRef: true, userRef: true },
  });
  const sentTo = new Set(done.map((d) => `${d.companyRef}:${d.userRef ?? ''}`));
  let sent = 0;
  let failed = 0;
  let retry = 0;
  for (const c of companies) {
    const companyName = (c.legalName ?? c.name).trim();
    if (!c.memberships.length) {
      const row = await deps.db.contractNoticeDelivery.findFirst({
        where: { noticeId, companyRef: c.id, userRef: null },
        select: { id: true },
      });
      if (!row) {
        await deps.db.contractNoticeDelivery.create({
          data: { noticeId, companyRef: c.id, companyName, error: 'NO_OWNER' },
        });
      }
      failed++;
      continue;
    }
    for (const { user } of c.memberships) {
      if (sentTo.has(`${c.id}:${user.id}`)) continue;
      const lang = langOf(user.locale);
      const clock = () => deps.now?.() ?? new Date();
      const effectiveOn = recipientEffectiveOn(notice.effectiveOn, clock());
      const mail = contractNoticeMail({
        lang,
        name: user.name,
        companyName,
        version: notice.version,
        previousVersion: archivedVersion(notice.previousVersion),
        effectiveOn,
        publicUrl: deps.publicUrl,
        changes: changes[lang],
      });
      const key = { noticeId, companyRef: c.id, userRef: user.id };
      let ok = false;
      try {
        ok = await deps.send({
          to: user.email,
          subject: mail.subject,
          text: mail.text,
          idempotencyKey: `contract-notice-${noticeId}-${c.id}-${user.id}`,
        });
      } catch {
        ok = false;
      }
      // Писмото може да тръгне след полунощ в Рим: доказателството пази 30 дни от деня на изпращането (т. 8.2).
      const sentAt = clock();
      const result = ok
        ? { sentAt, error: null, effectiveOn: recipientEffectiveOn(effectiveOn, sentAt) }
        : { sentAt: null, error: 'SEND_FAILED' };
      await deps.db.contractNoticeDelivery.upsert({
        where: { noticeId_companyRef_userRef: key },
        create: { ...key, companyName, email: user.email, ...result },
        update: { companyName, email: user.email, ...result },
      });
      if (ok) sent++;
      else retry++;
    }
  }
  // Неизпратено писмо → задачата пада и опитва пак; фирма без титуляр (NO_OWNER) не се оправя с повторен опит.
  if (retry) throw new NoticeSendError('SEND_FAILED');
  return { sent, failed: failed + retry };
}

export interface NoticeSummary {
  id: string;
  version: string;
  previousVersion: string | null;
  effectiveOn: string;
  createdAt: Date;
  counts: { sent: number; pending: number; failed: number };
  failed: { companyName: string; email: string | null; error: string }[];
  /** Изпратени късно: тяхната дата е след тази на известието. */
  later: { companyName: string; email: string | null; effectiveOn: string }[];
}

/** Известията за мастър панела: броят изпратени, чакащи (без ред още) и с грешка, и редовете с грешка. */
export async function noticeSummaries(db: PrismaClient): Promise<NoticeSummary[]> {
  const notices = await db.contractNotice.findMany({
    orderBy: { createdAt: 'desc' },
    take: 20,
    include: {
      deliveries: {
        select: { companyName: true, email: true, sentAt: true, error: true, effectiveOn: true },
        orderBy: { companyName: 'asc' },
      },
    },
  });
  const owners = await db.membership.count({ where: { role: 'OWNER', user: { active: true } } });
  const orphans = await db.company.count({
    where: { memberships: { none: { role: 'OWNER', user: { active: true } } } },
  });
  return notices.map((n) => {
    const sent = n.deliveries.filter((d) => d.sentAt).length;
    const failedRows = n.deliveries.filter((d) => !d.sentAt);
    return {
      id: n.id,
      version: n.version,
      previousVersion: n.previousVersion,
      effectiveOn: n.effectiveOn,
      createdAt: n.createdAt,
      counts: {
        sent,
        failed: failedRows.length,
        pending: Math.max(0, owners + orphans - n.deliveries.length),
      },
      failed: failedRows.map((d) => ({
        companyName: d.companyName,
        email: d.email,
        error: d.error ?? 'SEND_FAILED',
      })),
      later: n.deliveries
        .filter((d) => d.sentAt && d.effectiveOn && d.effectiveOn > n.effectiveOn)
        .map((d) => ({ companyName: d.companyName, email: d.email, effectiveOn: d.effectiveOn! })),
    };
  });
}
