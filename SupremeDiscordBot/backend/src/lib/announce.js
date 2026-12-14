// backend/src/lib/announce.js — потвърдено обявяване на приключени раздавания и анкети.
//
// Одит за готовност (14.12.2026): трите пътя на приключване на раздаване (cron, таблото,
// /giveaway end|reroll) пишеха endedAt + победителите и известяваха бота с
// notifyBot(...).catch(() => {}). Бот, рестартиран в същата минута (деплой), не обявяваше
// нищо: бутонът „Enter“ оставаше жив, а базата водеше раздаването за приключено. Същото
// за затварянето на анкета. Сега:
//   • announcedAt се пише САМО когато ботът потвърди (notifyBotVerbose без botError);
//   • retryUnannounced (минутната задача в scheduler.js) преобявява непотвърдените със
//     СЪЩИТЕ победители — без ново теглене — между 1 мин и 24 ч след края.
// Ако ботът е обработил заявката, но отговорът се е загубил (timeout), повторът обявява
// втори път със същите победители — по-добре от загубено обявяване.
import { prisma } from "./prisma.js";
import { notifyBotVerbose } from "../services/botNotifier.js";
import { pushPollUpdate } from "./pollUpdate.js";

/** Колко назад търсим непотвърдени (по-старите не се преобявяват — вече е без смисъл). */
export const ANNOUNCE_RETRY_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** Прясно приключените ги обявява пътят, който ги приключи; повторът ги чака минута. */
export const ANNOUNCE_RETRY_GRACE_MS = 60 * 1000;
const RETRY_BATCH = 10;

/**
 * Обявява приключено раздаване през бота. true = ботът потвърди и announcedAt е записан.
 * @param {{id:string, serverId:string, channelId:string, messageId?:string|null, prize:string}} g
 */
export async function announceGiveaway(g, winners, { reroll = false } = {}) {
  const r = await notifyBotVerbose("GIVEAWAY_ENDED", {
    // serverId е задължителен: ботът резолвира канала В РАМКИТЕ на guild-а (cross-tenant).
    serverId: g.serverId,
    giveawayId: g.id,
    channelId: g.channelId,
    messageId: g.messageId,
    prize: g.prize,
    winners,
    ...(reroll ? { reroll: true } : {}),
  });
  if (!r || r.botError) return false;
  await prisma.giveaway.updateMany({ where: { id: g.id }, data: { announcedAt: new Date() } });
  return true;
}

/** Преобявява непотвърдените раздавания и анкети. Вика се от минутната задача. */
export async function retryUnannounced(now = new Date()) {
  const window = {
    lte: new Date(now.getTime() - ANNOUNCE_RETRY_GRACE_MS),
    gte: new Date(now.getTime() - ANNOUNCE_RETRY_MAX_AGE_MS),
  };
  const out = { giveaways: 0, polls: 0 };

  const giveaways = await prisma.giveaway.findMany({
    where: { announcedAt: null, endedAt: window },
    select: { id: true, serverId: true, channelId: true, messageId: true, prize: true, winnerIds: true },
    orderBy: { endedAt: "asc" },
    take: RETRY_BATCH,
  });
  for (const g of giveaways) {
    if (await announceGiveaway(g, g.winnerIds || [])) out.giveaways++;
  }

  const polls = await prisma.poll.findMany({
    where: { announcedAt: null, closedAt: window, messageId: { not: null } },
    select: { id: true },
    orderBy: { closedAt: "asc" },
    take: RETRY_BATCH,
  });
  for (const p of polls) {
    if (await pushPollUpdate(p.id)) out.polls++;
  }
  return out;
}
