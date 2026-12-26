import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import { addMonths } from '../billing/quote.js';
import type { SendMail } from '../mail/send.js';
import { CLOSURE_DAYS, scheduleClosure } from './closure.js';

/**
 * Изтекъл абонамент (SPEC инв. 65): 12 месеца само четене (износът остава), писмо до собствениците 30 дни преди
 * края, после закриване като от собственика (60 дни до изтриването, инв. 31). Отменено закриване изчаква 30 дни —
 * време за плащане. Фирма без срок (без двете дати) не изтича никога.
 */
export const RETAIN_MONTHS = 12;
export const NOTICE_DAYS = 30;
const DAY = 86_400_000;
const day = (d: Date) => d.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' });

interface Row {
  id: string;
  name: string;
  end: Date;
  expiryNoticeFor: Date | null;
  closureCancelledAt: Date | null;
}

export async function closeExpired(
  deps: { db: PrismaClient; send: SendMail; logger?: Logger },
  now = new Date(),
): Promise<{ noticed: number; closed: number }> {
  // Краят е преди (сега + 30 дни − 12 месеца): в прозореца за писмото или вече за закриване.
  const threshold = addMonths(new Date(now.getTime() + NOTICE_DAYS * DAY), -RETAIN_MONTHS);
  const rows = await deps.db.$queryRaw<Row[]>`
    SELECT "id", "name", GREATEST("trialUntil", "paidUntil") AS "end", "expiryNoticeFor", "closureCancelledAt"
    FROM "Company"
    WHERE "closureScheduledFor" IS NULL AND GREATEST("trialUntil", "paidUntil") <= ${threshold}
    ORDER BY "end" ASC
    LIMIT 200`;
  let noticed = 0;
  let closed = 0;
  for (const r of rows) {
    const closeAt = addMonths(r.end, RETAIN_MONTHS);
    const owners = await deps.db.membership.findMany({
      where: { companyId: r.id, role: 'OWNER' },
      select: { user: { select: { email: true, name: true } } },
    });
    const mail = async (subject: string, key: string, lines: string[]) => {
      for (const o of owners) {
        await deps
          .send({
            to: o.user.email,
            subject,
            idempotencyKey: key,
            text: [
              `Buongiorno ${o.user.name},`,
              '',
              ...lines,
              '',
              'Rotta — Carbon Stealth VCC',
            ].join('\n'),
          })
          .catch(() => deps.logger?.warn({ companyId: r.id }, 'писмото за изтичането не тръгна'));
      }
    };

    if (now >= closeAt) {
      if (
        r.closureCancelledAt &&
        r.closureCancelledAt.getTime() > now.getTime() - NOTICE_DAYS * DAY
      ) {
        continue;
      }
      const scheduledFor = await deps.db.$transaction(async (tx) => {
        // Под заключения ред: междувременно платено или поискано закриване — нищо.
        await tx.$executeRaw`SELECT 1 FROM "Company" WHERE "id" = ${r.id}::uuid FOR UPDATE`;
        const c = await tx.company.findUniqueOrThrow({
          where: { id: r.id },
          select: { trialUntil: true, paidUntil: true, closureScheduledFor: true },
        });
        const end = [c.trialUntil, c.paidUntil]
          .filter((d): d is Date => d !== null)
          .reduce<Date | null>((a, b) => (a && a > b ? a : b), null);
        if (c.closureScheduledFor || !end || addMonths(end, RETAIN_MONTHS) > now) return null;
        return scheduleClosure(tx, {
          companyId: r.id,
          now,
          actorUserId: null,
          action: 'company.closure_auto',
          meta: { expiredAt: end.toISOString() },
        });
      });
      if (!scheduledFor) continue;
      closed += 1;
      await mail(
        `Rotta — ${r.name}: contratto chiuso`,
        `expiry-closed-${r.id}-${scheduledFor.toISOString()}`,
        [
          `il contratto di ${r.name} con Rotta è chiuso: l'abbonamento è scaduto il ${day(r.end)} e non è stato`,
          `rinnovato in ${RETAIN_MONTHS} mesi. I dati saranno cancellati il ${day(scheduledFor)}.`,
          '',
          "Fino ad allora puoi esportarli dalle Impostazioni, oppure annullare la chiusura e rinnovare l'abbonamento.",
        ],
      );
      continue;
    }

    if (r.expiryNoticeFor?.getTime() === closeAt.getTime()) continue;
    const marked = await deps.db.company.updateMany({
      where: { id: r.id, closureScheduledFor: null },
      data: { expiryNoticeFor: closeAt },
    });
    if (marked.count !== 1) continue;
    noticed += 1;
    await mail(
      `Rotta — ${r.name}: i dati saranno cancellati se non rinnovi`,
      `expiry-notice-${r.id}-${closeAt.toISOString()}`,
      [
        `l'abbonamento di ${r.name} a Rotta è scaduto il ${day(r.end)}: il servizio è in sola lettura e puoi`,
        'consultare ed esportare i dati.',
        '',
        `Il ${day(closeAt)} chiuderemo il contratto; i dati saranno cancellati ${CLOSURE_DAYS} giorni dopo.`,
        "Per continuare, rinnova dalla pagina «Abbonamento». Per tenere i tuoi dati, usa l'esportazione",
        'completa nelle Impostazioni.',
      ],
    );
  }
  return { noticed, closed };
}
