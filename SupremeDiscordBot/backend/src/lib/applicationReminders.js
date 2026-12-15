// backend/src/lib/applicationReminders.js
// Напомняне за нерешена кандидатура (v61, docs/APPLICATION_REVIEW_SPEC.md, А9–А10).
//
// Собственикът: „In the application form, we should have the possibility to tag a certain role if a
// decision hasn't been taken in a certain time, so no application gets forgotten or lost if there
// are too many.“
//
// Правилото: кандидатура в PENDING, `reminderAfterHours` след подаването (после — след последното
// напомняне) тагва `reminderRoleIds` на формата в канала за преглед. Най-много MAX_REMINDERS пъти.
// Всяко напомняне се ВЗИМА с условен запис по `remindersSent` (две инстанции на планировчика не
// пращат двойно). Ботът не отговаря (мрежа, 5xx → null) → записът се връща и следващото минаване
// опитва пак; трайна пречка (няма канал, няма роли → `{ok:false}`) остава броена.
import { prisma } from "./prisma.js";
import { notifyBot } from "../services/botNotifier.js";

export const MAX_REMINDERS = 3;
const HOUR_MS = 60 * 60 * 1000;
const BATCH = 50;

/** Едно минаване. Връща броя пратени напомняния. */
export async function runApplicationReminders(now = new Date()) {
  const forms = await prisma.form.findMany({
    where: { isApplication: true, reminderAfterHours: { gt: 0 }, NOT: { reminderRoleIds: { isEmpty: true } } },
    select: { id: true, serverId: true, name: true, reminderRoleIds: true, reminderAfterHours: true },
  });
  let sent = 0;
  for (const form of forms) {
    const cutoff = new Date(now.getTime() - form.reminderAfterHours * HOUR_MS);
    const due = await prisma.application.findMany({
      where: {
        formId: form.id,
        serverId: form.serverId,
        status: "PENDING",
        remindersSent: { lt: MAX_REMINDERS },
        reviewChannelId: { not: null },
        OR: [
          { lastRemindedAt: null, createdAt: { lte: cutoff } },
          { lastRemindedAt: { lte: cutoff } },
        ],
      },
      orderBy: { createdAt: "asc" },
      take: BATCH,
      select: { id: true, userId: true, createdAt: true, reviewChannelId: true, reviewMessageId: true, remindersSent: true, lastRemindedAt: true },
    });
    for (const app of due) {
      const n = app.remindersSent + 1;
      const claimed = await prisma.application.updateMany({
        where: { id: app.id, status: "PENDING", remindersSent: app.remindersSent },
        data: { remindersSent: n, lastRemindedAt: now },
      });
      if (claimed.count !== 1) continue;
      const result = await notifyBot("APPLICATION_REMINDER", {
        serverId: form.serverId,
        channelId: app.reviewChannelId,
        messageId: app.reviewMessageId,
        roleIds: form.reminderRoleIds,
        applicantId: app.userId,
        formName: form.name,
        waitingHours: Math.max(1, Math.floor((now.getTime() - new Date(app.createdAt).getTime()) / HOUR_MS)),
        reminder: n,
        max: MAX_REMINDERS,
      }).catch(() => null);
      if (result == null) {
        // Ботът не е стигнат — връщаме напомнянето (условно: само ако никой друг не го е мръднал).
        await prisma.application.updateMany({
          where: { id: app.id, remindersSent: n },
          data: { remindersSent: app.remindersSent, lastRemindedAt: app.lastRemindedAt },
        }).catch(() => {});
        continue;
      }
      if (result.ok) sent++;
    }
  }
  return sent;
}
