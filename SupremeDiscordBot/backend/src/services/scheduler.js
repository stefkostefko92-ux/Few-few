// backend/src/services/scheduler.js
// Scheduled background jobs using node-cron.
// Handles: archive cleanup, expired session cleanup.
// Import this file once from index.js — it starts all crons automatically.

import cron from "node-cron";
import { runRetentionJob } from "../jobs/dataRetention.js";
import { runDunningJob } from "../jobs/dunning.js";
import { runWhitelabelTokenSweep } from "../jobs/whitelabelToken.js";
import { prisma } from "../lib/prisma.js";
import { pushPollUpdate } from "../lib/pollUpdate.js";
import { announceGiveaway, retryUnannounced } from "../lib/announce.js";
import { effectivePremiumWhere, effectiveFreeWhere } from "../lib/premium.js";
import { drawWinners } from "../lib/giveawayDraw.js";
import { firePollClosed, fireGiveawayEnded } from "../lib/webhookEvents.js";
import { nextOccurrence } from "../lib/recurrence.js";
import { planDueMessages } from "../lib/scheduledPlan.js";
import { eachPage } from "../lib/paginate.js";
import { listInactivityTargets, listSlaTargets } from "../lib/ticketSettings.js";
import { runApplicationReminders } from "../lib/applicationReminders.js";
import { restoreLostPremiumTranscripts } from "../lib/transcriptRestore.js";
import { runArchiveCleanup } from "../lib/archiveCleanup.js";

// ─── Обвивка на планираните задачи ───────────────────────────────────────────
// node-cron НЕ чака предното изпълнение: три от задачите тук вървят всяка минута
// и правят HTTP извиквания с 10-секунден timeout в последователен цикъл. Бавен
// ран се застъпва със следващия и едно и също съобщение тръгва два пъти.
// Освен това провалът вътре в cron callback се поглъщаше напълно — никой не
// слуша `execution:failed` на node-cron, значи спрял дунинг или спряло GDPR
// изтриване са напълно невидими. (Наблюдателят + Качествения, 07.08.2026)
// ─── ЧАСОВА ЗОНА ─────────────────────────────────────────────────────────────
// node-cron без `timezone` ползва ЛОКАЛНАТА зона на процеса. Всеки коментар тук
// пише „UTC“, но нищо не го налагаше: сменен TZ в контейнера (или базов образ с
// друга зона) размества всяко разписание безшумно. Най-опасен е „5 0 * * *“ —
// дневната ролка на метриките смята „вчера“, тоест при изместена граница на
// деня редовете се дублират или зейва дупка. Явната зона го прави декларация,
// не предположение. CRON_TZ позволява промяна без пипане на кода.
const TZ = { timezone: process.env.CRON_TZ || "UTC" };



/**
 * Провал на задача: лог + Sentry. ЕДИНСТВЕНИЯТ начин да се съобщи за грешка тук.
 *
 * ЗАЩО (Наблюдателят, одит 07.08.2026): обвивката `job()` по-долу има Sentry
 * клон, но той е НЕДОСТИЖИМ — всяка от десетте задачи има собствен try/catch,
 * който гълта грешката и пише само в конзолата. Тоест cron задача можеше да се
 * проваля при ВСЯКО задействане месеци наред без нито едно събитие в таблото.
 * Точно този клас вече ни изгоря веднъж: три задачи споделяха ключ за
 * заключване и две от тях никога не се изпълняваха — открихме го при одит, не
 * от аларма.
 *
 * Умишлено НЕ махаме вътрешните catch: те са там, за да не сваля една паднала
 * задача останалите. Променяме само това, че провалът вече се ЧУВА.
 */
async function jobFail(name, err) {
  console.error(`[Scheduler] ${name}:`, err?.message);
  try {
    const Sentry = await import("@sentry/node");
    Sentry.captureException(err, { tags: { job: name } });
  } catch { /* Sentry по избор — логът остава */ }
}

/**
 * Пулс на успешно изпълнение — записва се САМО за дневните/седмичните задачи.
 *
 * ЗАЩО (Наблюдателят, одит 07.08.2026): провалът вече се чува през `jobFail`,
 * но задача, която ПРЕСТАНЕ ДА СЕ ПУСКА, не се проваля — тя просто мълчи, и
 * няма как да я различиш от „нямаше работа“. Точно това ни се случи: три задачи
 * споделяха ключ за заключване и две никога не се изпълняваха.
 *
 * Не измисляме нова таблица: `audit_logs` вече има индекс по `createdAt`, а
 * заявката „последен пулс по задача“ е един GROUP BY. Само дневните, защото
 * минутните биха залели дневника.
 */
const lastBeat = new Map(); // job name → timestamp на последния записан пулс
const HEARTBEAT_EVERY_MS = 60 * 60 * 1000;

async function jobHeartbeat(name, meta = {}) {
  try {
    await prisma.auditLog.create({
      data: { actorTag: "SCHEDULER", action: `JOB_OK_${name.toUpperCase().replace(/-/g, "_")}`, targetId: name, metadata: meta },
    });
    lastBeat.set(name, Date.now());
  } catch { /* пулсът никога не бива да поваля задачата */ }
}

const running = new Set();
function job(name, fn) {
  return async () => {
    if (running.has(name)) {
      console.warn(`[Scheduler] ${name} още върви — пропускам това задействане (застъпване)`);
      return;
    }
    running.add(name);
    const started = Date.now();
    try {
      await fn();
      // Универсален пулс, ДРОСЕЛИРАН до 1/час на задача. Одитът на 09.08.2026
      // показа дупката на стария подход „само дневните пишат": минутна задача,
      // която спре, мълчи неразличимо от „нямаше работа" — а алармата в
      // MONITORING.md гледа точно last-seen по JOB_OK_%. Дроселът пази одита
      // от заливане (≤24 реда/ден на задача), а изричният jobHeartbeat в
      // дневните задачи (с богата мета) опреснява same картата, значи не дублира.
      if ((Date.now() - (lastBeat.get(name) || 0)) >= HEARTBEAT_EVERY_MS) {
        await jobHeartbeat(name, { throttled: true });
      }
    } catch (err) {
      await jobFail(name, err);
    } finally {
      running.delete(name);
      const ms = Date.now() - started;
      if (ms > 30_000) console.warn(`[Scheduler] ${name} отне ${Math.round(ms / 1000)}s`);
    }
  };
}


// ─── Job 1: Archive cleanup ───────────────────────────────────────────────────
// Runs daily at 03:00 UTC. Срокът е изборът на оператора (`archiveRetentionDays`:
// Free 7/14/30, платен и 90/180/365/безсрочно). След срока транскриптът става маркер,
// а съобщенията и свободният текст се трият (3.17.0, Р3.5) — реализацията е в
// lib/archiveCleanup.js, вкл. прозореца за експорт след края на платения период
// (чл. 16(4) Дир. (ЕС) 2019/770; Правният Разбирач, одит 07.08.2026).

cron.schedule("0 3 * * *", job("archive-cleanup", async () => {
  console.log("[Scheduler] Running archive cleanup...");
  try {
    const { cleaned, deferred, errors } = await runArchiveCleanup();
    if (cleaned > 0) console.log(`[Scheduler] Archive cleanup: ${cleaned} тикета изчистени по срока`);
    if (deferred > 0) console.log(`[Scheduler] Archive cleanup: ${deferred} сървъра пропуснати — още в прозореца за експорт`);
    await jobHeartbeat("archive-cleanup", { cleaned, deferred, errors });
  } catch (err) {
    await jobFail("archive-cleanup", err);
  }
}), TZ);

// ─── Job 1б: Възстановяване на Premium транскрипти (3.16.0) ─────────────────
// Всяка нощ в 03:30 UTC, след метлата. До 3.16.0 Premium през Discord и многосървърните пакети имаха
// срок 30 дни и метлата триеше транскриптите им; съобщенията остават, затова
// транскриптът се генерира наново (lib/transcriptRestore.js). По 200 на обход —
// натрупаното се изчиства за няколко нощи, без да товари базата.
cron.schedule("30 3 * * *", job("premium-transcript-restore", async () => {
  const { restored, failed } = await restoreLostPremiumTranscripts();
  if (restored || failed) console.log(`[Scheduler] Premium транскрипти: възстановени ${restored}, неуспешни ${failed}`);
  await jobHeartbeat("premium-transcript-restore", { restored, failed });
}), TZ);

// ─── Job 2: Expired session cleanup ──────────────────────────────────────────
// Runs every hour. Removes Discord OAuth2 sessions that have expired.
// connect-pg-simple handles express sessions separately (pruneSessionInterval).
// This job cleans our custom sessions table used for Discord API calls.

cron.schedule("0 * * * *", job("session-cleanup", async () => {
  try {
    const result = await prisma.session.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    if (result.count > 0) {
      console.log(`[Scheduler] Cleaned ${result.count} expired Discord sessions`);
    }
  } catch (err) {
    await jobFail("session-cleanup", err);
  }
}), TZ);

// ─── Job 3: Premium archive retention enforcement ────────────────────────────
// When a server downgrades from Premium to Base, their retention becomes 30 days.
// This job enforces that — runs weekly on Sunday at 04:00 UTC.

cron.schedule("0 4 * * 0", job("retention-weekly", async () => {
  try {
    // Set archiveRetentionDays = 30 for any non-premium server that has null retention
    // (null means "forever" which is a Premium perk)
    // „Ефективно free“ — сървъри с грант/trial пазят unlimited retention.
    // updateMany не поддържа relation филтри → findMany + updateMany по id.
    // 3.17.0 (Р3.3/Р3.4): и срок над 30 дни (90/180/365) е платен избор → 30.
    const downgraded = await prisma.server.findMany({
      where: { AND: [effectiveFreeWhere(), { OR: [{ archiveRetentionDays: null }, { archiveRetentionDays: { gt: 30 } }] }] },
      select: { id: true },
      take: 1000,
    });
    const result = downgraded.length
      ? await prisma.server.updateMany({
          where: { id: { in: downgraded.map((s) => s.id) } },
          data: { archiveRetentionDays: 30 },
        })
      : { count: 0 };
    if (result.count > 0) {
      console.log(`[Scheduler] Enforced 30-day retention on ${result.count} downgraded servers`);
    }
    await jobHeartbeat("retention-weekly", { enforced: result.count });
  } catch (err) {
    await jobFail("retention-weekly", err);
  }
}), TZ);

// ─── Job 4: Inactivity auto-close (v1.5 — Premium) ───────────────────────────
// Runs every 30 minutes. Closes tickets that have had no activity for X hours
// (inactivityCloseHours). v60: тикет от форма — по формата; без форма — по панела
// (lib/ticketSettings.js → listInactivityTargets, всеки тикет само веднъж).

cron.schedule("*/30 * * * *", job("inactivity-autoclose", async () => {
  try {
    // Premium-gated — вкл. грант/trial покритие
    const targets = await listInactivityTargets(prisma, effectivePremiumWhere());

    if (!targets.length) return;

    const { notifyBotVerbose } = await import("./botNotifier.js");

    for (const target of targets) {
      const panel = { id: target.id, inactivityCloseHours: target.hours }; // за лога и известието
      const cutoff = new Date(Date.now() - target.hours * 60 * 60 * 1000);

      const inactiveTickets = await prisma.ticket.findMany({
        where: {
          ...target.where,
          status: { in: ["OPEN", "CLAIMED"] },
          lastActivityAt: { lt: cutoff },
        },
        select: { id: true, channelId: true, serverId: true, number: true, creatorId: true },
      });

      let closedNow = 0;
      for (const t of inactiveTickets) {
        try {
          // Т2: затварянето е на БОТА (същата функция като бутона: категория
          // „затворени“/заключена нишка, Reopen/Delete, транскрипт, ЛС, оценка,
          // лог) върху условен запис в базата (`lastActivityAt < cutoff`).
          // Ботът недостъпен → в базата нищо не се е променило и следващият ход
          // (30 мин) опитва пак — преди: известието се губеше без повторен опит.
          const r = await notifyBotVerbose("TICKET_AUTO_CLOSE", {
            ticketId: t.id,
            serverId: t.serverId,
            channelId: t.channelId,
            hours: panel.inactivityCloseHours,
            inactiveBeforeMs: cutoff.getTime(),
          });
          if (r?.botError) {
            console.warn(`[inactivity] bot unavailable for ticket ${t.id}, retry next run: ${r.botError}`);
            continue;
          }
          if (r?.closed) closedNow++;
        } catch (err) {
          console.error(`[inactivity] failed on ticket ${t.id}:`, err.message);
        }
      }

      if (closedNow > 0) {
        console.log(`[Scheduler] Auto-closed ${closedNow} inactive tickets for ${target.kind} ${panel.id}`);
      }
    }
  } catch (err) {
    await jobFail("inactivity-autoclose", err);
  }
}), TZ);

// ─── Job 5: Giveaway auto-end (v1.8) ───────────────────
cron.schedule("* * * * *", job("giveaway-autoend", async () => {
  try {
    const due = await prisma.giveaway.findMany({
      where: { endedAt: null, endsAt: { lte: new Date() } },
      include: { entries: true },
    });
    if (!due.length) return;
    for (const g of due) {
      // Същото теглене като ръчното приключване (lib/giveawayDraw.js): печелят само
      // хора, които още са в сървъра (А4).
      const winners = await drawWinners(g, g.entries);
      // Условен запис: ако ръчен /giveaway end вече го е приключил, не обявяваме втори път.
      const won = await prisma.giveaway.updateMany({ where: { id: g.id, endedAt: null }, data: { endedAt: new Date(), winnerIds: winners } });
      if (won.count === 0) continue;
      // Потвърдено обявяване (lib/announce.js): при недостъпен бот announcedAt остава
      // празен и минутната задача „announce-retry“ преобявява със същите победители.
      await announceGiveaway(g, winners);
      // Webhook-ът тръгва от ВСИЧКИ пътища на приключване (А2) — и от автоматичния.
      fireGiveawayEnded(g, winners, g.entries.length).catch(() => {});
    }
  } catch (err) { await jobFail("giveaway-autoend", err); }
}), TZ);

// ─── Job 5a: Повторно обявяване на непотвърдени раздавания и анкети ─────────
// Одит за готовност (14.12.2026): обявяването беше fire-and-forget — бот, рестартиран
// в минутата на приключването, губеше победителите завинаги. Тук — същите победители,
// без ново теглене, между 1 мин и 24 ч след края (lib/announce.js).
cron.schedule("* * * * *", job("announce-retry", async () => {
  try {
    const r = await retryUnannounced();
    if (r.giveaways || r.polls) console.log(`[Scheduler] announce-retry: ${r.giveaways} giveaway(s), ${r.polls} poll(s)`);
  } catch (err) { await jobFail("announce-retry", err); }
}), TZ);

// ─── Job 5b: Poll auto-close ───────────────────
// The /poll duration_hours option sets closesAt; without this job it was dead
// (polls never closed). Closes due polls and re-renders the Discord message.
cron.schedule("* * * * *", job("poll-autoclose", async () => {
  try {
    const due = await prisma.poll.findMany({
      where: { closedAt: null, closesAt: { lte: new Date() } },
      select: { id: true, serverId: true },
    });
    if (!due.length) return;
    for (const p of due) {
      // Условен запис: анкета, затворена ръчно в същата минута, не се затваря
      // и не се обявява втори път.
      const closed = await prisma.poll.updateMany({ where: { id: p.id, closedAt: null }, data: { closedAt: new Date() } });
      if (closed.count === 0) continue;
      await pushPollUpdate(p.id);
      firePollClosed(p.id, p.serverId).catch(() => {});
    }
  } catch (err) { await jobFail("poll-autoclose", err); }
}), TZ);

// ─── Job 6: Scheduled messages (v1.8) ────────────────────
// Таван на обработените за една минута; над него остатъкът чака следващата.
const SCHEDULED_PER_TICK_MAX = 5000;
cron.schedule("* * * * *", job("scheduled-messages", async () => {
  try {
    // Всички дължими, на страници (lib/paginate.js), с общ таван за една минута.
    // НЕ „първите 500 по sendAt“: редове, които тази минута само чакат (сървър
    // без Premium под 24 ч, неуспешно изпращане), щяха да заемат прозореца и
    // съобщенията на плащащите зад тях да закъсняват с часове.
    const dueRaw = [];
    const dueNow = new Date();
    await eachPage(prisma.scheduledMessage, { where: { sentAt: null, sendAt: { lte: dueNow } } }, async (m) => {
      if (dueRaw.length < SCHEDULED_PER_TICK_MAX) dueRaw.push(m);
    }, { key: "id" });
    if (!dueRaw.length) return;

    // Premium-gated (както Job 1/SLA): без tier проверка насрочените/повтарящите
    // се съобщения на сървър, паднал на free (seat detach, отмяна, дунинг),
    // продължаваха да се изпращат ВЕЧНО. `scheduled_messages` няма FK към Server
    // (orphan таблица), затова филтрираме на две стъпки: питаме кои от засегнатите
    // сървъри са ЕФЕКТИВНО premium и пропускаме останалите. (Одит 07.08.2026)
    const serverIds = [...new Set(dueRaw.map((m) => m.serverId))];
    const premiumIds = new Set(
      (await prisma.server.findMany({
        where: { id: { in: serverIds }, ...effectivePremiumWhere() },
        select: { id: true },
      })).map((s) => s.id),
    );
    // Какво става с всяко: изпращане, отпадане или преместване напред (А9, lib/scheduledPlan.js).
    const plan = planDueMessages(dueRaw, premiumIds, new Date());
    for (const m of plan.expire) {
      // Еднократно съобщение, просрочено над 24 часа, не се изпраща със закъснение —
      // нито на Free сървър, нито когато Premium се върне след месеци.
      await prisma.scheduledMessage.update({ where: { id: m.id }, data: { sentAt: new Date() } });
      await prisma.auditLog.create({
        data: {
          actorId: null, actorTag: "SYSTEM_SCHEDULER", serverId: m.serverId,
          action: "SCHEDULED_MESSAGE_EXPIRED", targetId: m.id,
          metadata: { channelId: m.channelId, sendAt: m.sendAt, premium: premiumIds.has(m.serverId) },
        },
      }).catch(() => {});
    }
    for (const a of plan.advance) {
      // Повтарящо се съобщение на сървър без Premium: напред без изпращане.
      await prisma.scheduledMessage.update({ where: { id: a.id }, data: { sendAt: a.sendAt } });
    }
    const due = plan.send;
    if (!due.length) return;
    const { notifyBot } = await import("./botNotifier.js");
    for (const m of due) {
      // Резултатът СЕ ЧЕТЕ. Досега `.catch(()=>{})` изяждаше провала и редът
      // веднага се маркираше като изпратен — еднократно съобщение, чийто канал е
      // изтрит или ботът е офлайн, изчезваше без следа, а таблото твърдеше
      // „изпратено“. (Кодаджията, 07.08.2026)
      const sent = await notifyBot("SCHEDULED_MESSAGE_SEND", m).catch(() => null);

      if (sent?.ok !== true) {
        // Не маркираме — ще опитаме пак на следващата минута. Но НЕ вечно:
        // след 24 часа безуспешни опити се отказваме с одитен запис, иначе
        // счупен канал би генерирал шум завинаги.
        const ageMs = Date.now() - new Date(m.sendAt).getTime();
        if (ageMs < 24 * 60 * 60 * 1000) {
          console.warn(`[Scheduler] насрочено съобщение ${m.id} НЕ е изпратено — ще опитам пак`);
          continue;
        }
        console.error(`[Scheduler] насрочено съобщение ${m.id} се отказва след 24ч опити`);
        await prisma.auditLog.create({
          data: {
            actorId: null, actorTag: "SYSTEM_SCHEDULER", serverId: m.serverId,
            action: "SCHEDULED_MESSAGE_FAILED", targetId: m.id,
            metadata: { channelId: m.channelId, sendAt: m.sendAt },
          },
        }).catch(() => {});
      }

      const update = { sentAt: new Date() };
      if (m.recurrence) {
        // Следващото изпращане: същият МЕСТЕН час в зоната на съобщението, а
        // месечното остава на своя ден (31-во → последния ден на месеца) — А5,
        // lib/recurrence.js. Преди: `setMonth(+1)` местеше 31.01 на 03.03 завинаги,
        // а часът в UTC бягаше с час при смяната на времето.
        update.sentAt = null;
        update.sendAt = nextOccurrence(m.sendAt, m.recurrence, new Date(), { timeZone: m.timeZone, anchorDay: m.anchorDay });
      }
      await prisma.scheduledMessage.update({ where: { id: m.id }, data: update });
    }
  } catch (err) { await jobFail("scheduled-messages", err); }
}), TZ);

// ─── Job 7 (v2.0–v3.2): trial-expiry-dm — ПРЕМАХНАТ (v3.3) ────────────────────
// Продуктът вече няма пробен период (решение на собственика, 12.09.2026 —
// Discord Premium Apps също не поддържа trial). Заварените `trialEndsAt` се
// зачитат само на четене в lib/premium.js до естественото им изтичане.

// ─── Job 8: Daily metrics snapshot (v2.1) ───────────────────────────
// Runs at 00:05 UTC every day. Aggregates yesterday's ticket/form/app/verification
// activity into daily_metrics for fast analytics queries.
cron.schedule("5 0 * * *", job("daily-metrics-rollup", async () => {
  try {
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    yesterday.setUTCHours(0, 0, 0, 0);
    const endOfYesterday = new Date(yesterday);
    endOfYesterday.setUTCHours(23, 59, 59, 999);

    // Get distinct server IDs that had activity yesterday
    const activeServers = await prisma.ticket.findMany({
      where: { createdAt: { gte: yesterday, lte: endOfYesterday } },
      select: { serverId: true },
      distinct: ["serverId"],
    });

    for (const { serverId } of activeServers) {
      const [
        ticketsOpened, ticketsClosed, ticketsEscalated,
        formsSubmitted, appsApproved, appsDenied,
        verSuccess, verFailure,
      ] = await Promise.all([
        prisma.ticket.count({ where: { serverId, createdAt: { gte: yesterday, lte: endOfYesterday } } }),
        prisma.ticket.count({ where: { serverId, closedAt:  { gte: yesterday, lte: endOfYesterday } } }),
        prisma.auditLog.count({ where: { serverId, action: "TICKET_ESCALATED", createdAt: { gte: yesterday, lte: endOfYesterday } } }),
        prisma.application.count({ where: { serverId, createdAt: { gte: yesterday, lte: endOfYesterday } } }),
        prisma.application.count({ where: { serverId, status: "APPROVED", updatedAt: { gte: yesterday, lte: endOfYesterday } } }),
        prisma.application.count({ where: { serverId, status: "DENIED",   updatedAt: { gte: yesterday, lte: endOfYesterday } } }),
        prisma.verificationAttempt.count({ where: { panel: { serverId }, success: true,  createdAt: { gte: yesterday, lte: endOfYesterday } } }),
        prisma.verificationAttempt.count({ where: { panel: { serverId }, success: false, createdAt: { gte: yesterday, lte: endOfYesterday } } }),
      ]);

      await prisma.dailyMetric.upsert({
        where: { serverId_date: { serverId, date: yesterday } },
        create: {
          serverId, date: yesterday,
          ticketsOpened, ticketsClosed, ticketsEscalated,
          formsSubmitted,
          applicationsApproved: appsApproved,
          applicationsDenied:   appsDenied,
          verificationsSuccess: verSuccess,
          verificationsFailure: verFailure,
        },
        update: {
          ticketsOpened, ticketsClosed, ticketsEscalated,
          formsSubmitted,
          applicationsApproved: appsApproved,
          applicationsDenied:   appsDenied,
          verificationsSuccess: verSuccess,
          verificationsFailure: verFailure,
        },
      });
    }
    console.log(`[Scheduler] Daily metrics snapshotted for ${activeServers.length} servers`);
    await jobHeartbeat("daily-metrics-rollup");
  } catch (err) {
    await jobFail("daily-metrics-rollup", err);
  }
}), TZ);

// ─── Job 9: SLA breach detection (v31 — Premium) ─────────────────────────────
// Runs every 10 minutes. For panels with an SLA configured, flags tickets that
// missed the first-response or resolution target and DMs the assignee (or the
// server owner if unclaimed). `slaBreachedAt` is the "already notified" marker
// — once set we never re-check that ticket again (no spam on every run).
// Batched (take 200 per dimension per panel) + try/catch per ticket so one bad
// row can't take down the whole job.

const SLA_BREACH_COLOR = 0xed4245; // Discord "danger" red

function slaDashboardUrl(serverId, ticketId) {
  // Детайлен маршрут /tickets/:id няма (App.jsx има само списъка) — линкът
  // водеше към 404. Списъкът е живият маршрут; тикетът се намира по номера.
  return `${process.env.FRONTEND_URL || ""}/dashboard/${serverId}/tickets`;
}

async function notifySlaBreach({ ticket, panel, type, minutesLate }) {
  const { dmUser } = await import("./botNotifier.js");
  const targetUserId = ticket.assigneeId || ticket.server?.ownerId;
  if (!targetUserId) return "none"; // няма кому — не е „за повторен опит“

  const label = type === "first_response" ? "First-response" : "Resolution";
  const ticketLabel = ticket.number != null ? `#${ticket.number}` : ticket.id;

  // Т14: резултатът решава дали маркерът се записва. `null` = ботът е недостъпен
  // (временно) → повторен опит на следващия ход; `{ok:false}` = трайна пречка
  // (затворени ЛС) → повече опити нямат смисъл; иначе е доставено.
  const delivery = await dmUser(targetUserId, {
    title: `⚠️ SLA breached — ${label}`,
    description:
      `Ticket **${ticketLabel}** in **${panel?.name || "unknown panel"}** missed its ` +
      `${label.toLowerCase()} SLA by ~${minutesLate} min.\n\n` +
      `**[Open ticket](${slaDashboardUrl(ticket.serverId, ticket.id)})**`,
    color: SLA_BREACH_COLOR,
    timestamp: new Date().toISOString(),
  }, { purpose: "SLA_BREACH", serverId: ticket.serverId, ticketId: ticket.id }).catch(() => null);
  if (delivery == null) return "retry";
  return delivery.ok === false ? "permanent" : "sent";
}

// v61 — напомняне за нерешени кандидатури (docs/APPLICATION_REVIEW_SPEC.md, А9–А10).
cron.schedule("*/5 * * * *", job("application-reminders", async () => {
  const sent = await runApplicationReminders(new Date());
  if (sent) console.log(`[application-reminders] ${sent} reminder(s) sent`);
}), TZ);

cron.schedule("*/10 * * * *", job("sla-watch", async () => {
  try {
    const now = new Date();
    // SLA is a Premium feature — grant/trial covered too. v60: тикет от форма — по
    // формата; без форма — по панела (listSlaTargets, всеки тикет само веднъж).
    const targets = await listSlaTargets(prisma, effectivePremiumWhere(now));

    if (!targets.length) return;

    let breached = 0;

    for (const target of targets) {
      const panel = {
        id: target.id, name: target.name,
        slaFirstResponseMinutes: target.firstResponseMinutes, slaResolutionMinutes: target.resolutionMinutes,
      };
      const scopeMeta = target.kind === "form" ? { formId: target.id } : { panelId: target.id };
      // ── (a) First-response breach ──────────────────────────────────────
      if (panel.slaFirstResponseMinutes) {
        const cutoff = new Date(now.getTime() - panel.slaFirstResponseMinutes * 60 * 1000);
        const overdue = await prisma.ticket.findMany({
          where: {
            ...target.where,
            status: { in: ["OPEN", "CLAIMED"] },
            firstResponseAt: null,
            slaBreachedAt: null,
            createdAt: { lt: cutoff },
          },
          select: { id: true, serverId: true, number: true, assigneeId: true, createdAt: true },
          take: 200,
        });

        for (const t of overdue) {
          try {
            const minutesLate = Math.round((now.getTime() - t.createdAt.getTime()) / 60000) - panel.slaFirstResponseMinutes;
            const server = await prisma.server.findUnique({ where: { id: t.serverId }, select: { ownerId: true } });
            // Т14: маркерът се записва СЛЕД известието. Преди: маркер → ЛС; затворени
            // ЛС/паднал бот значеше загубена аларма без повторен опит.
            const delivery = await notifySlaBreach({ ticket: { ...t, server }, panel, type: "first_response", minutesLate });
            if (delivery === "retry") continue;
            await prisma.ticket.update({ where: { id: t.id }, data: { slaBreachedAt: now } });
            await prisma.auditLog.create({
              data: {
                actorId: null,
                actorTag: "SYSTEM",
                serverId: t.serverId,
                action: "SLA_BREACH",
                targetId: t.id,
                metadata: { type: "first_response", ...scopeMeta, minutesLate },
              },
            });
            breached++;
          } catch (err) {
            console.error(`[sla] first-response breach failed for ticket ${t.id}:`, err.message);
          }
        }
      }

      // ── (b) Resolution breach ──────────────────────────────────────────
      if (panel.slaResolutionMinutes) {
        const cutoff = new Date(now.getTime() - panel.slaResolutionMinutes * 60 * 1000);
        const overdue = await prisma.ticket.findMany({
          where: {
            ...target.where,
            status: { in: ["OPEN", "CLAIMED"] },
            // v44: СОБСТВЕН маркер. Дотук филтрираше по slaBreachedAt — тоест
            // тикет с first-response пробив никога не вдигаше resolution аларма.
            slaResolutionBreachedAt: null,
            createdAt: { lt: cutoff },
          },
          select: { id: true, serverId: true, number: true, assigneeId: true, createdAt: true },
          take: 200,
        });

        for (const t of overdue) {
          try {
            const minutesLate = Math.round((now.getTime() - t.createdAt.getTime()) / 60000) - panel.slaResolutionMinutes;
            const server = await prisma.server.findUnique({ where: { id: t.serverId }, select: { ownerId: true } });
            const delivery = await notifySlaBreach({ ticket: { ...t, server }, panel, type: "resolution", minutesLate });
            if (delivery === "retry") continue; // ботът е недостъпен → следващия ход (10 мин)
            await prisma.ticket.update({ where: { id: t.id }, data: { slaResolutionBreachedAt: now } });
            await prisma.auditLog.create({
              data: {
                actorId: null,
                actorTag: "SYSTEM",
                serverId: t.serverId,
                action: "SLA_BREACH",
                targetId: t.id,
                metadata: { type: "resolution", ...scopeMeta, minutesLate },
              },
            });
            breached++;
          } catch (err) {
            console.error(`[sla] resolution breach failed for ticket ${t.id}:`, err.message);
          }
        }
      }
    }

    if (breached > 0) {
      console.log(`[Scheduler] SLA breach check: flagged ${breached} tickets`);
    }
  } catch (err) {
    await jobFail("sla-watch", err);
  }
}), TZ);

// ─── Осиновени задачи (одит 09.08.2026) ─────────────────────────────────────
// ГДПР ретенцията и дунингът живееха на голи setTimeout в jobs/*.js: грешките
// умираха в console.error, нула Sentry, нула пулс, нула застъпващ lock, зашита
// зона. Тоест ЗАКОНОВОТО изтриване и ПАРИТЕ бяха точно в неохранявания
// планировчик. Тук минават през job() като всички останали; часовете са
// разместени спрямо archive-cleanup (03:00), защото двата пипат същите редове.

// ─── v57 Резервни копия на сървъра (docs/BACKUP_SPEC.md) ────────────────────
// Всеки час — автоматичните копия по плана; на всеки 2 мин — пазачът на възстановяванията;
// всяка нощ — изтеклите копия (90 дни след махането на бота) и старата история.
cron.schedule("17 * * * *", job("server-backups", async () => {
  const { runAutoBackups } = await import("../jobs/backups.js");
  const r = await runAutoBackups();
  if (r.created || r.failed) console.log(`[Scheduler] server-backups: ${JSON.stringify(r)}`);
}), TZ);
cron.schedule("*/2 * * * *", job("backup-restore-watchdog", async () => {
  const { runRestoreWatchdog } = await import("../jobs/backups.js");
  await runRestoreWatchdog();
}), TZ);
cron.schedule("35 3 * * *", job("backup-retention", async () => {
  const { purgeExpiredBackups } = await import("../lib/backups.js");
  const r = await purgeExpiredBackups();
  if (r.backups || r.restores) console.log(`[Scheduler] backup-retention: ${JSON.stringify(r)}`);
}), TZ);

cron.schedule("15 3 * * *", job("gdpr-retention", async () => {
  const r = await runRetentionJob();
  await jobHeartbeat("gdpr-retention", {
    ticketsAnonymized: r?.ticketsAnonymized ?? 0,
    auditLogsDeleted: r?.auditLogsDeleted ?? 0,
    errors: r?.errors?.length ?? 0,
  });
  // Провалите на отделни записи се трупат в r.errors — това е ЧАСТИЧЕН провал
  // и трябва да се чуе, не да пътува погребан в metadata JSON.
  if (r?.errors?.length) await jobFail("gdpr-retention", new Error(`${r.errors.length} частични провала: ${r.errors[0].type}/${r.errors[0].error}`));
}), TZ);

cron.schedule("45 3 * * *", job("dunning", async () => {
  const r = await runDunningJob();
  await jobHeartbeat("dunning", { downgraded: r?.downgraded ?? 0, graceExpired: r?.graceExpired ?? 0 });
}), TZ);

// К1 (3.18.0): метла за белия токен — унищожава копието му до срока от EULA 8.4/8.6 (след дунинга в 45 3).
// Частичен провал (errors > 0) е развалено правно обещание → чува се в Sentry, не се погребва в metadata.
cron.schedule("50 3 * * *", job("whitelabel-token", async () => {
  const r = await runWhitelabelTokenSweep({ now: new Date() });
  const errors = Array.isArray(r?.errors) ? r.errors.length : Number(r?.errors ?? 0);
  await jobHeartbeat("whitelabel-token", {
    marked: r?.marked ?? 0, cleared: r?.cleared ?? 0, destroyed: r?.destroyed ?? 0, errors,
  });
  if (errors > 0) await jobFail("whitelabel-token", new Error(`${errors} частични провала при метлата за белия токен`));
}), TZ);

// К2.7 (3.18.0): нощно запечатване на стар текст на тикети и кандидатури (идемпотентно, по партиди).
cron.schedule("30 4 * * *", job("at-rest-backfill", async () => {
  const { runAtRestBackfill } = await import("../lib/atRestBackfill.js");
  const r = await runAtRestBackfill({ prisma });
  await jobHeartbeat("at-rest-backfill", { sealed: r?.sealed ?? 0, skipped: r?.skipped ?? 0, errors: Array.isArray(r?.errors) ? r.errors.length : Number(r?.errors ?? 0) });
  const errs = Array.isArray(r?.errors) ? r.errors.length : Number(r?.errors ?? 0);
  if (errs > 0) await jobFail("at-rest-backfill", new Error(`${errs} частични провала при запечатването`));
}), TZ);

// ─── v50 Server Season: изтекли роли от магазина ────────────────────────────
// Покупка с durationDays носи expiresAt; на всеки 15 min (не */10 — той е на sla-watch,
// а тестовете индексират задачите по cron израз) казваме на бота да махне
// ролята и маркираме revokedAt (идемпотентно — при провал на бота ще опитаме пак).
cron.schedule("*/15 * * * *", job("game-shop-expiry", async () => {
  const { expireShopPurchases } = await import("../lib/game/shopExpiry.js");
  const { revoked } = await expireShopPurchases();
  if (revoked) await jobHeartbeat("game-shop-expiry", { revoked });
}), TZ);

// ─── v72: временните роли (/tr) падат на минутата ────────────────────────────
// Секундата 20 е нарочна: не се бие с останалите минутни задачи, а изразът е уникален (тестовете индексират по него).
cron.schedule("20 * * * * *", job("temp-role-expiry", async () => {
  const { expireTempRoles } = await import("../lib/tempRoles.js");
  const r = await expireTempRoles();
  if (r.removed || r.failed) console.log(`[temp-roles] махнати ${r.removed}, останали заради магазина ${r.kept}, върнати ${r.restored}, провалени ${r.failed}`);
}), TZ);

// ─── v50 Server Season, етап 3: куестове и trivia ────────────────────────────
// Куестове: изтеклите → FAILED/COMPLETED с награди; сървър с включени куестове
// и без жив куест получава седмичния (ротация по седмица). Уникален cron израз
// (":07") — тестовете индексират задачите по израз.
cron.schedule("7 * * * *", job("game-quests", async () => {
  const { expireQuests, ensureWeeklyQuest } = await import("../lib/game/questOps.js");
  const ended = await expireQuests();
  // С курсор през ВСИЧКИ сървъри (И2): `take: 500` без подредба връщаше едни и същи
  // 500 реда и сървърите след тях никога не получаваха седмичен куест.
  let started = 0;
  await eachPage(prisma.gameSettings, { where: { enabled: true, questEnabled: true }, select: { serverId: true } }, async (s) => {
    const r = await ensureWeeklyQuest(s.serverId);
    if (r?.created) started++;
  }, { key: "serverId", onError: (err, s) => console.warn(`[game-quests] сървър ${s.serverId}: ${err?.message}`) });
  if (started || ended.failed || ended.completed) await jobHeartbeat("game-quests", { started, ...ended });
}), TZ);

// Trivia: затваря изтеклите кръгове (ботът показва отговора) и публикува
// насрочените (дневно = Premium, седмично = всички).
cron.schedule("11 * * * *", job("game-trivia", async () => {
  const { closeExpiredRounds, scheduleDue } = await import("../lib/game/trivia.js");
  const closed = await closeExpiredRounds();
  const posted = await scheduleDue();
  if (closed || posted) await jobHeartbeat("game-trivia", { closed, posted });
}), TZ);

// Етап 4: краят на сезона (веднъж на сървър, идемпотентно по lastSeasonId) —
// топ 3 по сезонно XP към бота за обява, seasonXp → 0; нива/искри/спътници остават.
// На всеки 5 минути, не веднъж дневно (одит 25.09.2026): нулирането трие и XP-то,
// натрупано в НОВИЯ сезон между края на стария и пускането на задачата — при
// 04:23 това бяха до 4 часа игра. Сега прозорецът е ≤ 5 min; когато всички сървъри
// са затворени, задачата е една заявка за сезоните + празен findMany.
cron.schedule("*/5 * * * *", job("game-season", async () => {
  const { closeSeasonIfEnded } = await import("../lib/game/season.js");
  const r = await closeSeasonIfEnded();
  if (r.closed) await jobHeartbeat("game-season", r);
}), TZ);

console.log("[Scheduler] Background jobs started");
