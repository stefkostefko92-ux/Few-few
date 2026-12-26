// backend/src/lib/applicationDetach.js
// Преди изтриване на кандидатури: откача ги от тикетите им и чисти архива, който носи отговорите (3.19.0, Д6).
//
// От 3.19.0 HTML транскриптът съдържа отговорите на кандидатурата. Изтриване, което махаше само реда,
// би ги оставило в архива на тикета. Транскриптът става празен и се прави наново от съобщенията при
// първото отваряне (routes/archive.js). Изчистен от срока за пазене архив не се пипа: маркерът му е
// доказателството за изтриването, а съобщенията вече ги няма.
import { prisma } from "./prisma.js";
import { RETENTION_MARKER_PREFIX } from "./transcriptAtRest.js";
import { lockTranscripts, isTranscriptBusy, TX_TIMEOUT_MS } from "./transcriptLock.js";

const CHUNK = 1000;

async function detachApplications(tx, where) {
  const linked = { applicationId: { not: null }, application: where };
  await tx.ticket.updateMany({
    where: { ...linked, archiveHtml: { not: null }, NOT: { archiveHtml: { startsWith: RETENTION_MARKER_PREFIX } } },
    data: { applicationId: null, archiveHtml: null },
  });
  await tx.ticket.updateMany({ where: linked, data: { applicationId: null } });
}

/** ID-тата, които отговарят на условието СЛЕД заключването: сменен междувременно статус не влиза и не излиза по средата. */
async function lockRows(tx, where) {
  const ids = (rows) => rows.map((r) => r.id);
  const found = ids(await tx.application.findMany({ where, select: { id: true } }));
  const locked = [];
  for (let i = 0; i < found.length; i += CHUNK) {
    const part = found.slice(i, i + CHUNK);
    await tx.$queryRaw`SELECT 1 AS ok FROM "applications" WHERE "id" = ANY(${part}) ORDER BY "id" FOR UPDATE`;
    locked.push(...ids(await tx.application.findMany({ where: { AND: [where, { id: { in: part } }] }, select: { id: true } })));
  }
  return locked;
}

/**
 * Изтриване на кандидатури в една транзакция: архивите се чистят, после редовете се трият.
 *
 * Първа е ИЗКЛЮЧИТЕЛНАТА заключалка на транскриптите: път, който вече е прочел отговорите (затваряне,
 * първо отваряне на архива), довършва записа си преди нас и архивът му се чиства. Без нея той го записваше
 * СЛЕД изтриването, а връзката към кандидатурата, по която би се намерил, вече я няма.
 *
 * @param where условие за `Application`
 * @param {{ refuse?: (tx) => Promise<object|null>, after?: (tx) => Promise<void> }} [steps]
 *   refuse — върне ли нещо, то е отговорът и НИЩО не е променено (нормалното връщане прави COMMIT, затова
 *   отказът е преди първия запис); after — останалото, което пада в същата транзакция.
 * @returns {Promise<{ count: number }>}
 */
export function deleteApplications(where, { refuse, after } = {}) {
  return prisma.$transaction(async (tx) => {
    await lockTranscripts(tx, { exclusive: true });
    const refused = await refuse?.(tx);
    if (refused) return { count: 0, ...refused };
    const ids = await lockRows(tx, where);
    let count = 0;
    for (let i = 0; i < ids.length; i += CHUNK) {
      const these = { id: { in: ids.slice(i, i + CHUNK) } };
      await detachApplications(tx, these);
      count += (await tx.application.deleteMany({ where: these })).count;
    }
    await after?.(tx);
    return { count };
  }, { timeout: TX_TIMEOUT_MS });
}

/** Заета заключалка → 503 „опитай пак“ (нищо не е изтрито); всичко друго е истинска грешка. */
export function replyIfBusy(err, res) {
  if (!isTranscriptBusy(err)) return false;
  res.set("Retry-After", "10").status(503).json({ error: "The server is busy right now. Nothing was deleted — please try again in a few seconds.", code: "BUSY" });
  return true;
}
