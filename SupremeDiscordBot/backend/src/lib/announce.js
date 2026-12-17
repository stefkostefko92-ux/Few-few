// backend/src/lib/announce.js — потвърдено обявяване на приключени раздавания и анкети.
//
// Одит за готовност (14.12.2026): трите пътя на приключване на раздаване (cron, таблото,
// /giveaway end|reroll) пишеха endedAt + победителите и известяваха бота с
// notifyBot(...).catch(() => {}). Бот, рестартиран в същата минута (деплой), не обявяваше
// нищо: бутонът „Enter“ оставаше жив, а базата водеше раздаването за приключено. Същото
// за затварянето на анкета. Сега:
//   • announcedAt се пише САМО когато ботът потвърди (ok, без botError);
//   • retryUnannounced (минутната задача в scheduler.js) преобявява непотвърдените със
//     СЪЩИТЕ победители — без ново теглене — между 1 мин и 24 ч след края.
// Червен екип (Разбивача, 14.12.2026):
//   • 4xx от бота (съобщението/каналът ги няма, лош payload) е ОКОНЧАТЕЛЕН отказ — записва
//     се announcedAt и редът излиза от опашката; иначе 10 такива задръстваха всички сървъри 24 ч;
//   • временният провал се отлага експоненциално (2, 4, 8 … 60 мин) по запис в паметта, така
//     че провалящите се не изместват свежите;
//   • повторът чете ТЕКУЩИТЕ победители точно преди изпращане и пише announcedAt само ако
//     още са същите (иначе застъпен reroll обявяваше старите след новите);
//   • провален reroll се преобявява като reroll (флагът се помни в паметта на процеса).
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
const RETRY_SCAN = 100;
const BACKOFF_MAX_MS = 60 * 60 * 1000;

/** id → { attempts, nextAt, reroll } — отлагане и флаг reroll за повторите (в паметта). */
const retryState = new Map();

/** Само за тестове. */
export function _resetAnnounceRetry() { retryState.clear(); }

/** "ok" | "final" (4xx — не се повтаря) | "retry" */
function outcome(r) {
  if (r && !r.botError && r.ok !== false) return "ok";
  if (r?.botStatus >= 400 && r.botStatus < 500) return "final";
  return "retry";
}

function backoff(id, now, extra = {}) {
  const prev = retryState.get(id) || { attempts: 0 };
  const attempts = prev.attempts + 1;
  const delay = Math.min(BACKOFF_MAX_MS, 60_000 * 2 ** attempts); // 2, 4, 8 … 60 мин
  retryState.set(id, { ...prev, ...extra, attempts, nextAt: now.getTime() + delay });
}

async function markGiveaway(id, winners) {
  // Само ако победителите още са тези, които обявихме (застъпен reroll ги е сменил → не).
  await prisma.giveaway.updateMany({ where: { id, winnerIds: { equals: winners } }, data: { announcedAt: new Date() } });
}

/**
 * Обявява приключено раздаване през бота. true = потвърдено (announcedAt е записан).
 * @param {{id:string, serverId:string, channelId:string, messageId?:string|null, prize:string}} g
 */
export async function announceGiveaway(g, winners, { reroll = false, now = new Date() } = {}) {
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
  const o = outcome(r);
  if (o === "ok") {
    retryState.delete(g.id);
    await markGiveaway(g.id, winners);
    return true;
  }
  if (o === "final") {
    retryState.delete(g.id);
    console.warn(`[announce] giveaway ${g.id}: окончателен отказ от бота (${r.botStatus} ${r.botError}) — не се повтаря`);
    await markGiveaway(g.id, winners);
    return false;
  }
  backoff(g.id, now, reroll ? { reroll: true } : {});
  return false;
}

const due = (id, now) => (retryState.get(id)?.nextAt ?? 0) <= now.getTime();

/** Преобявява непотвърдените раздавания и анкети. Вика се от минутната задача. */
export async function retryUnannounced(now = new Date()) {
  const window = {
    lte: new Date(now.getTime() - ANNOUNCE_RETRY_GRACE_MS),
    gte: new Date(now.getTime() - ANNOUNCE_RETRY_MAX_AGE_MS),
  };
  const out = { giveaways: 0, polls: 0 };

  const giveaways = (await prisma.giveaway.findMany({
    where: { announcedAt: null, endedAt: window },
    select: { id: true },
    orderBy: { endedAt: "asc" },
    take: RETRY_SCAN,
  })).filter((g) => due(g.id, now)).slice(0, RETRY_BATCH);
  for (const { id } of giveaways) {
    // Текущото състояние точно преди изпращане: обявен междувременно или сменени победители.
    const g = await prisma.giveaway.findUnique({
      where: { id },
      select: { id: true, serverId: true, channelId: true, messageId: true, prize: true, winnerIds: true, announcedAt: true },
    });
    if (!g || g.announcedAt) { retryState.delete(id); continue; }
    const reroll = !!retryState.get(id)?.reroll;
    if (await announceGiveaway(g, g.winnerIds || [], { reroll, now })) out.giveaways++;
  }

  const polls = (await prisma.poll.findMany({
    where: { announcedAt: null, closedAt: window, messageId: { not: null } },
    select: { id: true },
    orderBy: { closedAt: "asc" },
    take: RETRY_SCAN,
  })).filter((p) => due(p.id, now)).slice(0, RETRY_BATCH);
  for (const p of polls) {
    const r = await pushPollUpdate(p.id, { detailed: true });
    if (r === true) { retryState.delete(p.id); out.polls++; continue; }
    if (r?.final) {
      retryState.delete(p.id);
      console.warn(`[announce] poll ${p.id}: окончателен отказ от бота (${r.botStatus}) — не се повтаря`);
      await prisma.poll.updateMany({ where: { id: p.id }, data: { announcedAt: new Date() } });
      continue;
    }
    backoff(p.id, now);
  }
  return out;
}
