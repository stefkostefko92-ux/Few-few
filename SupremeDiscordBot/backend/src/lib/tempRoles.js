// backend/src/lib/tempRoles.js
// v72 (3.20.0) — временни роли. Срокът живее само тук: Discord няма срок на роля. Правата и йерархията ги
// вижда само ботът, затова той решава ДАЛИ (bot/src/utils/tempRoles.js); тук е записът и махането след срока.
// Критерии: docs/TEMP_ROLES_SPEC.md.
import { z } from "zod";
import { prisma } from "./prisma.js";
import { writeAudit } from "./auditLog.js";
import { notifyBotVerbose } from "../services/botNotifier.js";

export const TEMP_ROLE_MAX_HOURS = 8760; // една година
export const TEMP_ROLE_LIMIT = 2000; // активни на сървър
export const SNOWFLAKE = /^\d{17,20}$/;
const HOUR_MS = 3_600_000;
// Даването трае секунди. Непотвърден ред без причина, по-стар от това, значи, че потвърждението се е изгубило, а
// ролята е у човека: брои се за дадена (3.24.1). Иначе изгонен човек си я връщаше при следващото влизане.
const CONFIRM_MS = 5 * 60_000;
const lostConfirm = (now) => ({ appliedAt: null, lastError: null, createdAt: { lt: new Date(now.getTime() - CONFIRM_MS) } });

const snowflake = z.string().regex(SNOWFLAKE);
export const tempRoleSchema = z.object({
  userId: snowflake,
  roleId: snowflake,
  hours: z.number().int().min(1).max(TEMP_ROLE_MAX_HOURS),
}).strict();
export const botTempRoleSchema = tempRoleSchema.extend({ grantedById: snowflake.nullish() }).strict();

/**
 * Записва срока ПРЕДИ ботът да даде ролята (ВР1.4). `appliedAt` остава празно до потвърждението.
 * `previous` е старият срок — с него ботът връща записа, ако Discord откаже.
 */
export async function saveTempRole(serverId, { userId, roleId, hours, grantedById = null }) {
  const where = { serverId_userId_roleId: { serverId, userId, roleId } };
  const old = await prisma.tempRole.findUnique({ where });
  if (!old && (await prisma.tempRole.count({ where: { serverId } })) >= TEMP_ROLE_LIMIT) {
    return { ok: false, code: "TEMP_ROLE_LIMIT" };
  }
  const fresh = {
    grantedById: grantedById ?? null,
    expiresAt: new Date(Date.now() + hours * HOUR_MS),
    appliedAt: null, attempts: 0, lastError: null, nextTryAt: null,
    createdAt: new Date(), // непотвърден ред се мери по него: новото даване започва сега
  };
  const row = await prisma.tempRole.upsert({ where, create: { serverId, userId, roleId, ...fresh }, update: fresh });
  return {
    ok: true, id: row.id, expiresAt: fresh.expiresAt, created: !old,
    // И чакащият нов опит: без причината си редът би изглеждал като изгубено потвърждение (lostConfirm).
    previous: old ? {
      expiresAt: old.expiresAt, grantedById: old.grantedById, appliedAt: old.appliedAt, createdAt: old.createdAt,
      attempts: old.attempts, lastError: old.lastError, nextTryAt: old.nextTryAt,
    } : null,
  };
}

/** Ролята е у човека: редът е действащ и нищо не чака нов опит. */
const applied = () => ({ appliedAt: new Date(), attempts: 0, lastError: null, nextTryAt: null });

/**
 * Discord потвърди ролята → редът е действащ и действието влиза в одита — веднъж, и ако ботът повтори заявката.
 * `expiresAt` е срокът, който ТОЗИ опит е записал: даде ли друг същата роля междувременно, редът вече е негов и го
 * потвърждава той — иначе в одита влизаха неговото име и чуждите часове.
 */
export async function confirmTempRole(serverId, id, { hours, via, extended = false, expiresAt }) {
  const row = await prisma.tempRole.findFirst({ where: { id, serverId } });
  if (!row) return { ok: false };
  const { count } = await prisma.tempRole.updateMany({
    where: { id, serverId, appliedAt: null, ...(expiresAt && { expiresAt: new Date(expiresAt) }) }, data: applied(),
  });
  if (!count) return { ok: true };
  await writeAudit({
    actorId: row.grantedById, serverId, action: extended ? "TEMP_ROLE_CHANGED" : "TEMP_ROLE_GRANTED",
    targetId: row.userId, metadata: { roleId: row.roleId, hours, via },
  });
  return { ok: true };
}

/**
 * Discord отказа ролята → записът става какъвто е бил. `expiresAt` е срокът, който ТОЗИ опит е записал:
 * ако междувременно друг е дал същата роля, редът вече е негов и не се пипа (иначе ролята оставаше без срок).
 */
export async function rollbackTempRole(serverId, id, { previous, expiresAt }) {
  const where = { id, serverId, expiresAt: new Date(expiresAt) };
  if (!previous) return prisma.tempRole.deleteMany({ where });
  return prisma.tempRole.updateMany({
    where,
    data: {
      expiresAt: new Date(previous.expiresAt), grantedById: previous.grantedById ?? null,
      appliedAt: previous.appliedAt ? new Date(previous.appliedAt) : null,
      ...(previous.createdAt && { createdAt: new Date(previous.createdAt) }),
      attempts: previous.attempts ?? 0, lastError: previous.lastError ?? null,
      nextTryAt: previous.nextTryAt ? new Date(previous.nextTryAt) : null,
    },
  });
}

/** Активните временни роли на човек, най-близкият край първи. */
export function memberTempRoles(serverId, userId) {
  return prisma.tempRole.findMany({
    where: { serverId, userId, expiresAt: { gt: new Date() } },
    orderBy: { expiresAt: "asc" },
    select: { roleId: true, expiresAt: true, appliedAt: true },
  });
}

/**
 * Човекът има точно `roleIds` (прочетено от Discord в `checkedAt`) → записите за липсващите роли си отиват.
 * Роля, дадена след проверката или която в момента се дава, не се пипа: списъкът просто не я е видял.
 */
export function syncMember(serverId, userId, { roleIds, checkedAt }) {
  const seen = new Date(checkedAt);
  return prisma.tempRole.deleteMany({
    where: { serverId, userId, roleId: { notIn: roleIds }, OR: [{ appliedAt: { lt: seen } }, lostConfirm(seen)] },
  });
}

/** Човекът влезе пак, а ботът не успя да му върне тези роли → редовете чакат нов опит (retryGiveBacks). */
export function awaitGiveBack(serverId, userId, roleIds) {
  const now = new Date();
  return prisma.tempRole.updateMany({
    where: { serverId, userId, roleId: { in: roleIds }, expiresAt: { gt: now } },
    data: { appliedAt: null, nextTryAt: now, lastError: "UNAVAILABLE" },
  });
}

/**
 * Изгонен, баннат или отбанен: записите му си отиват. `before` — часът на наказанието, когато научаваме за него със
 * закъснение: даденото след него остава. Непотвърден ред се мери по създаването си.
 */
export const forgetMember = (serverId, userId, before) => prisma.tempRole.deleteMany({
  where: { serverId, userId, ...(before && { OR: [{ appliedAt: { lt: before } }, { appliedAt: null, createdAt: { lt: before } }] }) },
});

// ─── Проверка на пропуснатото, докато ботът не е слушал (3.23.0, ВР8) ─────────
/**
 * Потвърдените и тези, които още се опитваме да върнем (`appliedAt: null` с причина): и при тях човекът може да е
 * бил изгонен. Същото е с изгубено потвърждение. Даване, което върви в момента, не се брои.
 */
const toCheck = (now) => ({ expiresAt: { gt: now }, OR: [{ appliedAt: { not: null } }, { lastError: { not: null } }, lostConfirm(now)] });

/**
 * Сървърите, в които има какво да се връща. `botRemovedAt` нарочно не се гледа: ботът пита само за сървъри, в
 * които е, а поканен, докато е бил спрян, още се води „напуснал“.
 */
export async function serversToCheck(now = new Date()) {
  const rows = await prisma.server.findMany({
    where: { OR: [
      { tempRoles: { some: toCheck(now) } },
      { stickyRolesEnabled: true, memberRoleSnapshots: { some: {} } },
    ] },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** Временните роли и чакащите снимки на сървъра (или само на `userId`). Ролите в снимката се четат чак при връщането. */
export async function rolesToCheck(serverId, userId, now = new Date()) {
  const where = { serverId, ...(userId && { userId }) };
  const [temp, saved] = await Promise.all([
    prisma.tempRole.findMany({ where: { ...where, ...toCheck(now) }, select: { userId: true, roleId: true, appliedAt: true, createdAt: true } }),
    prisma.memberRoleSnapshot.findMany({ where: { ...where, server: { stickyRolesEnabled: true } }, select: { userId: true, capturedAt: true } }),
  ]);
  return { temp, saved };
}

/** Ботът върна ролите. Отговорът казва за кои още има запис: другите не бива да останат у човека (ВР8.7). */
export async function confirmGivenBack(serverId, userId, roleIds) {
  const where = { serverId, userId, roleId: { in: roleIds }, expiresAt: { gt: new Date() } };
  await prisma.tempRole.updateMany({ where, data: applied() });
  return (await prisma.tempRole.findMany({ where, select: { roleId: true } })).map((r) => r.roleId);
}

/** Трие точно редовете, които ботът е видял: дадена наново роля има друг час на потвърждение и остава. */
export const dropSeen = (serverId, userId, roles) => prisma.tempRole.deleteMany({
  where: { serverId, userId, OR: roles.map(({ roleId, appliedAt }) => ({ roleId, appliedAt: new Date(appliedAt) })) },
});

// ─── Махане след срока ───────────────────────────────────────────────────────
// Само тези причини се пазят в реда — отговорът на бота не влиза в базата като текст.
const REMOVE_ERRORS = new Set(["ROLE_ABOVE_BOT", "BOT_NO_PERMISSION", "ROLE_MANAGED", "ROLE_DANGEROUS", "BOT_NOT_IN_SERVER", "BOT_CONNECTING", "BOT_OFFLINE", "UNAVAILABLE"]);
// Собственият бот на сървъра се свързва: редът чака малко, без растящо изчакване; другите роли може да минат.
const CONNECTING_RETRY_MS = 120_000;

/** Кодът от отговора на бота: null = направено. */
export function botRefusal(r) {
  if (r?.ok) return null;
  if (!r || r.botError) return r?.botStatus ? "UNAVAILABLE" : "BOT_OFFLINE";
  return typeof r.code === "string" ? r.code : "UNAVAILABLE";
}

/** 1, 2, 4… минути след всеки провал, най-много час. */
export const retryDelayMs = (attempts) => Math.min(60, 2 ** Math.min(attempts, 10)) * 60_000;

/**
 * Изтекла роля от магазина, която ботът не може да свали сега, продължава като просрочена временна роля:
 * там има изчакване между опитите, причина в таблото и край след 30 дни. Срокът ѝ е „сега“, за да се
 * пробва цели 30 дни. Има ли вече ред за ролята, той остава — /tr може да е дал нов срок в същия миг.
 */
export function adoptExpiredRole({ serverId, userId, roleId }, refusal, now = new Date()) {
  return prisma.tempRole.upsert({
    where: { serverId_userId_roleId: { serverId, userId, roleId } },
    create: { serverId, userId, roleId, expiresAt: now, appliedAt: now, attempts: 1, lastError: reasonOf(refusal), nextTryAt: new Date(now.getTime() + retryDelayMs(0)) },
    update: {},
  });
}

/** Активна покупка на същата роля от магазина. */
export const isPaidRole = ({ serverId, userId, roleId }, now = new Date()) => prisma.shopPurchase.count({
  where: { serverId, userId, itemType: "ROLE", roleId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
});

const removalKey = ({ serverId, userId, roleId }) => `${serverId}:${userId}:${roleId}`;

// Платени роли, които Discord не прие обратно (ВР8.12): "сървър:човек:роля" → { ids, attempts, nextTryAt }.
// Памет, не таблица: случаят иска покупка в секундата, в която старата роля пада, И отказ на Discord.
const owedPaid = new Map();
// Няма човек или роля → няма какво да се връща, докато нещо не се промени.
const NOTHING_TO_GIVE = new Set(["MEMBER_MISSING", "ROLE_MISSING"]);

/** Купил я е пак, докато я сваляхме: покупката я е видяла още на място и не е дала нищо → връща се. */
export async function restoreIfPaid({ serverId, userId, roleId }, notify, { now = new Date(), attempts = 0 } = {}) {
  const ids = { serverId, userId, roleId };
  // Записва се предварително: ролята вече е свалена и редът ѝ го няма, а базата може да не отговори точно сега.
  owedPaid.set(removalKey(ids), { ids, attempts: attempts + 1, nextTryAt: now.getTime() + retryDelayMs(attempts) });
  if (await isPaidRole(ids, now)) {
    const refusal = botRefusal(await notify("TEMP_ROLE_RESTORE", ids));
    if (refusal) console.error(`[temp-roles] платената роля ${roleId} не беше върната в ${serverId}: ${refusal}`);
    if (refusal && !NOTHING_TO_GIVE.has(refusal)) return;
  }
  owedPaid.delete(removalKey(ids));
}

/** Новите опити за платените роли; спира, щом покупката вече не е в сила. */
async function retryPaid({ now, notify }) {
  for (const { ids, attempts, nextTryAt } of [...owedPaid.values()]) {
    if (nextTryAt > now.getTime()) continue;
    try { await restoreIfPaid(ids, notify, { now, attempts }); } catch (err) {
      console.error(`[temp-roles] платената роля ${ids.roleId} чака: ${err?.code || err?.name || "error"}`);
    }
  }
}

// Човек напуска, а ботът праща списъка с ролите му секунда по-късно (чака одитния дневник). Роля, паднала точно
// тогава, вече няма ред и влизаше в снимката завинаги. Задачата и снимката са в един процес → стига памет.
const JUST_REMOVED_MS = 2 * 60_000;
// Снимката може да дойде и часове по-късно, ако не сме отговаряли (ВР8.8): ботът я помни до два часа.
const KEEP_REMOVED_MS = 3 * HOUR_MS;
const removedAt = new Map(); // "сървър:човек:роля" → кога сме я свалили
export function noteRemoved(ids) {
  const now = Date.now();
  for (const [k, at] of removedAt) { if (at <= now - KEEP_REMOVED_MS) removedAt.delete(k); else break; }
  removedAt.delete(removalKey(ids));
  removedAt.set(removalKey(ids), now);
}
/** Свалена е малко преди човекът да излезе (`leftAt`, мс) или след това. */
export const wasJustRemoved = (ids, leftAt = Date.now()) => (removedAt.get(removalKey(ids)) || 0) > leftAt - JUST_REMOVED_MS;

const reasonOf = (code) => (REMOVE_ERRORS.has(code) ? code : "UNAVAILABLE");
/** Редът, КАКЪВТО го прочетохме: подновен междувременно ред не се трие и не се брои за провален. */
const sameRow = ({ id, serverId, expiresAt }) => ({ id, serverId, expiresAt });
/** Редът за този човек и роля СЕГА — и ако е изтрит и създаден наново с друго id. */
const currentRow = ({ serverId, userId, roleId }) => prisma.tempRole.findUnique({ where: { serverId_userId_roleId: { serverId, userId, roleId } } });

/**
 * Активна роля, която ние сме свалили → обратно у човека. Не стане ли, редът чака нов опит с празно `appliedAt`:
 * потвърден ред без роля сверката би приела за ръчно махнат и би го изтрила. Човек, който е напуснал, си я
 * получава при влизане. Редът може да изчезне и преди, и докато ботът я дава — тогава ролята не бива да остане.
 */
async function giveBack(row, { now, notify }) {
  const { serverId, userId, roleId } = row;
  if (!(await prisma.tempRole.count({ where: sameRow(row) }))) return "kept";
  const refusal = botRefusal(await notify("TEMP_ROLE_RESTORE", { serverId, userId, roleId }));
  const done = !refusal || refusal === "MEMBER_MISSING";
  const { count } = await prisma.tempRole.updateMany({
    where: sameRow(row),
    // Човека го няма: „сега“ би скрило изгонване отпреди този опит, което ботът още не е прочел (3.23.0, ВР8.4).
    data: done ? { ...applied(), ...(refusal && { appliedAt: row.createdAt }) }
      : { appliedAt: null, attempts: { increment: 1 }, lastError: reasonOf(refusal), nextTryAt: new Date(now.getTime() + retryDelayMs(row.attempts)) },
  });
  if (!count && !(await currentRow(row))) {
    await notify("TEMP_ROLE_EXPIRE", { serverId, userId, roleId });
    return "removed";
  }
  return done ? "restored" : refusal === "BOT_OFFLINE" ? "offline" : "failed";
}

/**
 * Ботът свали ролята → редът си отива. Подновен ли е междувременно (второ /tr), той остава и човекът си
 * получава ролята обратно (ВР3.4) — иначе тя оставаше без ред, тоест завинаги.
 */
export async function settleRemoval(row, { now = new Date(), notify = notifyBotVerbose } = {}) {
  noteRemoved(row); // преди триенето: снимката гледа и двете
  const { count } = await prisma.tempRole.deleteMany({ where: sameRow(row) });
  if (count) return "removed";
  const newer = await currentRow(row);
  if (!newer) return "removed";
  await giveBack(newer, { now, notify });
  return (await currentRow(row)) ? "restored" : "removed";
}

async function expireOne(row, { now, notify }) {
  const { serverId, userId, roleId } = row;
  const same = sameRow(row);
  // Редовете са прочетени наведнъж: удължен, докато е чакал реда си, не бива да загуби ролята дори за миг.
  if (!(await prisma.tempRole.count({ where: same }))) return "kept";
  // Платена роля от магазина със същия ID: временният срок не отнема купеното (ВР3.6).
  if (await isPaidRole(row, now)) {
    await prisma.tempRole.deleteMany({ where: same });
    return "kept";
  }
  const refusal = botRefusal(await notify("TEMP_ROLE_EXPIRE", { serverId, userId, roleId }));
  if (refusal) {
    const code = reasonOf(refusal);
    const after = (ms) => new Date(now.getTime() + ms);
    await prisma.tempRole.updateMany({
      where: same,
      data: code === "BOT_OFFLINE" ? { lastError: code }
        : code === "BOT_CONNECTING" ? { lastError: code, nextTryAt: after(CONNECTING_RETRY_MS) }
          : { attempts: { increment: 1 }, lastError: code, nextTryAt: after(retryDelayMs(row.attempts)) },
    });
    return code === "BOT_OFFLINE" ? "offline" : "failed";
  }
  const result = await settleRemoval(row, { now, notify });
  if (result === "removed") await restoreIfPaid(row, notify, { now });
  return result;
}

/** Връщанията, които не станаха от първия път (giveBack). */
async function retryGiveBacks(out, { now, notify }) {
  const rows = await prisma.tempRole.findMany({
    where: { expiresAt: { gt: now }, appliedAt: null, nextTryAt: { lte: now }, server: { botRemovedAt: null } },
    orderBy: { nextTryAt: "asc" }, take: 100,
  });
  for (const row of rows) {
    const result = await giveBack(row, { now, notify });
    if (result === "offline") { out.failed++; break; }
    out[result]++;
  }
}

/**
 * Маха просрочените роли. Първо се избират СЪРВЪРИТЕ, после до `perServer` реда от всеки — един сървър с
 * хиляди просрочени не държи останалите (ВР3.5). Грешка в един ред не спира другите.
 */
export async function expireTempRoles({ now = new Date(), notify = notifyBotVerbose, servers = 200, perServer = 25, parallel = 5 } = {}) {
  const out = { removed: 0, kept: 0, restored: 0, failed: 0 };
  const due = { expiresAt: { lte: now }, OR: [{ nextTryAt: null }, { nextTryAt: { lte: now } }], server: { botRemovedAt: null } };
  const queue = await prisma.tempRole.groupBy({
    by: ["serverId"], where: due, _min: { expiresAt: true }, orderBy: { _min: { expiresAt: "asc" } }, take: servers,
  });
  const worker = async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const rows = await prisma.tempRole.findMany({ where: { ...due, serverId: s.serverId }, orderBy: { expiresAt: "asc" }, take: perServer });
      for (const row of rows) {
        let result = "failed";
        try { result = await expireOne(row, { now, notify }); } catch (err) {
          console.error(`[temp-roles] ред ${row.id}: ${err?.code || err?.name || "error"}`);
        }
        // Ботът е един за всички: не отговаря ли, следващите редове само биха чакали таймаут след таймаут.
        if (result === "offline") { out.failed++; break; }
        out[result]++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, queue.length) }, worker));
  await retryGiveBacks(out, { now, notify });
  await retryPaid({ now, notify });
  return out;
}

/** Само за тестове. */
export const __test = { reset() { removedAt.clear(); owedPaid.clear(); } };
