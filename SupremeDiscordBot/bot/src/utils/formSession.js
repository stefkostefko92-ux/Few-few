// bot/src/utils/formSession.js
/**
 * Manages multi-step form sessions for a user.
 * Questions are delivered via DM (select menus for choice questions, text messages for others).
 * Supports logic branching: based on the answer, jump to a specific next question.
 */

import {
  ActionRowBuilder,
  StringSelectMenuBuilder,
} from "discord.js";
import {
  submitApplication,
  updateApplicationReviewMessage,
  getServer,
} from "./api.js";
import { buildReviewEmbed } from "./embed.js";
import { startApplicationThread, fullAnswersMessages, postFullAnswers } from "./applicationReview.js";
import { SUCCESS, DANGER, INFO } from "./colors.js";
import { isDmClosedError } from "./discordErrors.js";

import { sessionStore } from "./sessionStore.js";
import { t, resolveLang, resolveLangForGuild } from "../i18n/index.js";
import { checkAccessGate, formGateSettings, hasAccessGate } from "./accessGate.js";
import { claim, trackComponents } from "./liveComponents.js";
import { randomUUID } from "node:crypto";

/**
 * Идентификатор на този процес. Ключалката на DM формата живее в Redis (15 мин), а
 * колекторите — в паметта: след рестарт ключалка от предишния процес е мъртва и само
 * заключваше човека („вече е активна“) — одит за готовност 14.12.2026.
 */
export const BOOT_ID = randomUUID();

/** true = ключалката е от друг (предишен) процес → колекторите ѝ вече ги няма. */
export function isStaleFormLock(lock) {
  return !!lock && lock.boot !== BOOT_ID;
}

// ─── Споделена regex валидация (DM сесия + modal път) ────────────────────────
// ReDoS защита (OWASP A05): validationRegex идва от конфигурацията на формата
// (задава я админ на сървъра), входът е необработен потребителски текст, а
// процесът на бота е СПОДЕЛЕН между всички наематели. Злонамерен админ може да
// сложи катастрофичен шаблон (`(a|a)*$`, `(a+)+$`, …) и всяко подаване да
// замрази event loop-а за ВСИЧКИ сървъри.
//
// Патърн-блоклист + кап на входа НЕ е достатъчен: blocklist-ите теч(ат)
// (alternation-overlap го заобикаля), а катастрофичният backtracking е
// експоненциален в дължината на входа — 64 знака пак виси. Затова недоверения
// regex се изпълнява в WORKER thread с твърд timeout: катастрофичен шаблон
// блокира еднократния worker (който убиваме), не главния loop. Зависимост:
// нула (вграденото `node:worker_threads`), за разлика от re2 (нативен билд).
import { Worker } from "node:worker_threads";

const REGEX_INPUT_MAX = 512;      // разумен таван на входа (не защита сам по себе си)
// Щедър timeout: катастрофичният backtracking върви в ИЗОЛИРАН worker и НЕ
// блокира главния event loop — единствената цена е колко чака подаващият
// потребител. Затова таванът покрива уверено worker startup-а под натоварване
// (иначе легитимен regex „изтича“ фалшиво), без да отваря DoS към другите
// наематели. 1s: легитимните свършват за <5ms, катастрофичните се убиват.
const REGEX_TIMEOUT_MS = 1000;

// Самостоятелен worker: компилира и тества, връща булев резултат.
const WORKER_SRC = `
  const { parentPort, workerData } = require("node:worker_threads");
  try {
    const re = new RegExp(workerData.pattern);
    parentPort.postMessage({ ok: re.test(workerData.content) });
  } catch {
    parentPort.postMessage({ ok: true, malformed: true }); // грешен шаблон → приемаме
  }
`;

// Таван на ЕДНОВРЕМЕННИТЕ worker-и.
//
// ДЕФЕКТЪТ (одит сигурност, 16.08.2026): изолацията в worker реши правилния
// проблем (катастрофичният backtracking не блокира event loop-а), но създаде
// втори: worker се раждаше при ВСЕКИ отговор, без таван. Измерено на живо:
//      20 едновременни → RSS  44 →  250 MB   (~10 MB/worker)
//     100 едновременни → RSS  44 →  882 MB
//     300 едновременни → RSS  44 → 1800 MB, а самото пускане отне 9.5s
//
// Катастрофичен шаблон държи своя worker цяла секунда, значи припокриването е
// максимално точно когато най-боли. Рейд или просто голям сървър с форма стига
// до изчерпване на паметта — тоест защитата срещу ReDoS ставаше нов DoS вектор,
// само че по памет вместо по процесор. Забавянето на пускането удря и
// легитимните кандидатури.
//
// 8 е избрано по мярка, не на око: легитимен шаблон свършва за <5ms, значи 8
// нишки поемат ~1600 проверки/сек. Таванът хапе САМО катастрофичните (1s всяка),
// които и без това искаме да ограничим. Най-лошият случай по памет е ~80 MB.
const MAX_CONCURRENT_REGEX_WORKERS = 8;
let activeRegexWorkers = 0;
let capWarned = false;

/** @internal за тестове */
export function _activeRegexWorkers() { return activeRegexWorkers; }

export function validateAnswerAgainstRegex(question, content) {
  if (!question?.validationRegex) return Promise.resolve({ ok: true });
  if ((content || "").length > REGEX_INPUT_MAX) return Promise.resolve({ ok: false });

  // На тавана ПРИЕМАМЕ, без да пускаме шаблона. Същият избор като при таймаут и
  // при грешка: валидацията на формат е удобство за подаващия, а живият бот е
  // условие за ВСИЧКИ наематели. Отказът тук би дал на нападателя точно това,
  // което търси — чужди кандидатури да падат.
  if (activeRegexWorkers >= MAX_CONCURRENT_REGEX_WORKERS) {
    if (!capWarned) {
      capWarned = true;
      console.warn(
        `[formSession] таванът от ${MAX_CONCURRENT_REGEX_WORKERS} едновременни regex worker-а е достигнат — ` +
        "проверката на формат се прескача, докато натискът спадне. Този ред се показва веднъж на процес.",
      );
    }
    return Promise.resolve({ ok: true });
  }

  return new Promise((resolve) => {
    let done = false;
    let counted = false;
    const release = () => { if (counted) { counted = false; activeRegexWorkers--; } };
    const finish = (v) => { if (!done) { done = true; release(); resolve(v); } };
    let worker;
    try {
      activeRegexWorkers++;
      counted = true;
      worker = new Worker(WORKER_SRC, { eval: true, workerData: { pattern: question.validationRegex, content: content || "" } });
    } catch {
      return finish({ ok: true }); // не можем да стартираме worker → не наказвай потребителя
    }
    const timer = setTimeout(() => {
      console.warn(`[formSession] validationRegex timeout (>${REGEX_TIMEOUT_MS}ms, катастрофичен?) q${question.id}: ${question.validationRegex}`);
      worker.terminate().catch(() => {});
      finish({ ok: true }); // не изпълнявай опасния шаблон срещу event loop-а — приеми
    }, REGEX_TIMEOUT_MS);
    worker.once("message", (m) => { clearTimeout(timer); worker.terminate().catch(() => {}); finish({ ok: !!m.ok }); });
    worker.once("error", () => { clearTimeout(timer); worker.terminate().catch(() => {}); finish({ ok: true }); });
  });
}

// sessionStore: Redis-backed with in-memory fallback (see sessionStore.js)

// Timeout на per-question collector-ите. Изравнен с обещаните 15 мин И с Redis
// TTL-а на сесията (SESSION_TTL = 900s в sessionStore.js) — преди select/text
// колекторите изтичаха на 5/10 мин, преди самата сесия.
const SESSION_TIMEOUT_MS = 15 * 60 * 1000; // 15 минути

/**
 * Start a form session for a user. Sends questions via DM one at a time.
 *
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {Object} form     - Form object from the API (must include form.questions[])
 * @param {Object} panel    - Panel that triggered this form (may be a stub for /apply)
 */
export async function runFormSession(interaction, form, panel) {
  const lang = await resolveLang(interaction);

  if (!form?.questions?.length) {
    await interaction.editReply(t("form.noQuestions", lang)).catch(() => {});
    return;
  }

  const sessionKey = `${interaction.user.id}:${form.id}`;
  // Ключът на сесията носи formId, тоест един потребител можеше да води ДВЕ
  // РАЗЛИЧНИ форми едновременно. И двете създават collector върху СЪЩИЯ DM
  // канал с филтър „автор == потребителят" → един отговор влиза и в двете
  // сесии: въпросите се разминават, отговорите се смесват, кандидатурата
  // излиза безсмислена. (Качествения, 07.08.2026)
  //
  // В DM няма как да различим за коя форма е отговорът, затова инвариантът е
  // една активна форма на потребител — с изричен ключ-ключалка.
  const userLockKey = `lock:${interaction.user.id}`;

  // Мъртва ключалка от предишен процес (рестарт по средата на формата) се чисти заедно
  // със сесията си — иначе човекът остава заключен до изтичането ѝ.
  const existingLock = await sessionStore.get(userLockKey);
  if (isStaleFormLock(existingLock)) {
    await sessionStore.delete(userLockKey);
    if (existingLock.formId) await sessionStore.delete(`${interaction.user.id}:${existingLock.formId}`);
  }
  if (await sessionStore.has(sessionKey) || await sessionStore.has(userLockKey)) {
    try {
      const dmChannel = await interaction.user.createDM();
      await dmChannel.send(t("form.alreadyActive", lang));
    } catch (err) {
      // 3.18.2: ЛС не стигна — човекът вижда „провери ЛС“, а там няма нищо. Казваме го в отговора.
      console.warn(`Form already active, DM failed: ${err?.name || "Error"} ${err?.code ?? ""} ${err?.message}`);
      await interaction.editReply(t("form.alreadyActive", lang)).catch(() => {});
    }
    return;
  }

  const questions = [...form.questions].sort((a, b) => a.order - b.order);

  // Note: session must be JSON-serialisable for Redis storage.
  // Collectors are NOT stored — they are recreated per question. `lang` is
  // resolved once here (from the opening interaction) and carried in the
  // session so the whole DM flow — which has no interaction after this —
  // stays in the user's language.
  const session = {
    form,
    panel,
    questions,
    currentIndex: 0,
    answers: {},
    userId: interaction.user.id,
    guildId: interaction.guildId,
    channelId: interaction.channelId,
    lang,
    startedAt: Date.now(), // „Duration“ в съобщението за преглед (3.13.0, А5)
  };

  await sessionStore.set(sessionKey, session);
  await sessionStore.set(userLockKey, { formId: form.id, boot: BOOT_ID });

  try {
    const dmChannel = await interaction.user.createDM();
    await sendQuestion(interaction.client, dmChannel, session, sessionKey);
  } catch (err) {
    console.error(`Failed to DM user for form: ${err?.name || "Error"} ${err?.code ?? ""} ${err?.message}`);
    await sessionStore.delete(sessionKey);
    await sessionStore.delete(`lock:${session.userId}`);
    // 3.18.2: „разреши ЛС“ САМО при кодовете на Discord за затворени ЛС (50007, 50278). Всичко друго
    // беше казвано като затворени ЛС — и грешка в нашия код (INFO без импорт) живя месец, скрита зад него.
    const key = isDmClosedError(err) ? "form.dmFailed" : "form.startFailed";
    await interaction.editReply(t(key, lang)).catch(() => {});
  }
}

// ─── Question delivery ────────────────────────────────────────────────────────

async function sendQuestion(client, dmChannel, session, sessionKey) {
  const question = session.questions[session.currentIndex];
  const lang = session.lang || "en";

  if (!question) {
    await finishSession(client, dmChannel, session, sessionKey);
    return;
  }

  const num = session.currentIndex + 1;
  const total = session.questions.length;
  const requiredLabel = question.required ? t("form.requiredLabel", lang) : t("form.optionalLabel", lang);

  await dmChannel.send({
    embeds: [{
      title: t("form.questionTitle", lang, { form: session.form.name, num, total }),
      description: `**${question.label}**${
        question.placeholder ? `\n_${question.placeholder}_` : ""
      }\n\n${requiredLabel}`,
      color: INFO,
      footer: { text: t("form.cancelHint", lang) },
    }],
  });

  if (question.type === "SELECT" || question.type === "MULTI_SELECT") {
    await sendSelectQuestion(client, dmChannel, session, sessionKey, question);
  } else {
    await sendTextQuestion(client, dmChannel, session, sessionKey, question);
  }
}

/**
 * Опциите на падащото меню: до 25, по 100 знака, без празни и без повторени
 * СЛЕД рязането — Discord отхвърля меню с еднакви value-та и DM сесията
 * замръзваше (одит 15.12.2026).
 */
export function selectChoiceValues(raw) {
  const out = [];
  for (const c of Array.isArray(raw) ? raw : []) {
    if (c == null) continue;
    const v = String(c).slice(0, 100);
    if (!v.trim() || out.includes(v)) continue;
    out.push(v);
    if (out.length === 25) break;
  }
  return out;
}

/** Край на сесията: и отговорите, и ключалката „една форма на човек“. */
async function endSession(session, sessionKey) {
  await sessionStore.delete(sessionKey);
  await sessionStore.delete(`lock:${session.userId}`);
}

/**
 * Обработка на отговор от колектор. Колекторът не чака обещанието, затова грешка тук (най-често ЛС,
 * затворено по средата) оставаше необработена, а човекът — заключен в мъртва форма до 15 минути.
 */
async function guardStep(dmChannel, session, sessionKey, step) {
  try {
    await step();
  } catch (err) {
    console.error(`[formSession] стъпката се провали (form=${session.form?.id}): ${err?.code ?? ""} ${err?.message}`);
    await endSession(session, sessionKey).catch(() => {});
    if (!isDmClosedError(err)) await dmChannel.send(t("form.submitFailed", session.lang || "en")).catch(() => {});
  }
}

/**
 * Въпрос с меню. Слуша и менюто, и написаното: „cancel“ и „skip“ са обещани под всеки въпрос, а
 * точно написана опция е избор. `settle` пуска само ПЪРВИЯ отговор (Д3.5).
 */
async function sendSelectQuestion(client, dmChannel, session, sessionKey, question) {
  const choices = selectChoiceValues(question.choices);
  if (!choices.length) {
    // Misconfigured question — fall through as text
    await sendTextQuestion(client, dmChannel, session, sessionKey, question);
    return;
  }

  const isMulti = question.type === "MULTI_SELECT";
  const maxValues = isMulti ? Math.min(choices.length, 25) : 1;
  const lang = session.lang || "en";
  const customId = `form_select:${sessionKey}:${question.id}`;

  const menu = new StringSelectMenuBuilder()
    .setCustomId(customId)
    .setPlaceholder(t("form.selectPlaceholder", lang))
    .setMinValues(1)
    .setMaxValues(maxValues)
    .addOptions(
      choices.map((c) => ({ label: c, value: c }))
    );

  const release = trackComponents([customId]);
  try {
    await dmChannel.send({ components: [new ActionRowBuilder().addComponents(menu)] });
  } catch (err) {
    release();
    throw err;
  }

  // NOTE: never attach the collectors to the session object — sessions are
  // JSON.stringify'd into Redis and a Collector holds a circular client ref.
  const picked = dmChannel.createMessageComponentCollector({
    // Точният customId: менюто на предишен въпрос остава в ЛС и не бива да отговаря на този.
    filter: (i) => i.user.id === session.userId && i.customId === customId,
    time: SESSION_TIMEOUT_MS,
  });
  const typed = dmChannel.createMessageCollector({
    filter: (m) => m.author.id === session.userId,
    time: SESSION_TIMEOUT_MS,
  });

  let settled = false;
  const settle = () => {
    if (settled) return false;
    settled = true;
    release();
    picked.stop("answered");
    typed.stop("answered");
    return true;
  };
  const step = (fn) => guardStep(dmChannel, session, sessionKey, fn);

  picked.on("collect", (i) => {
    claim(i);
    const first = settle();
    return step(async () => {
      // Провал тук (изтекло взаимодействие) е само липсваща отметка в Discord — отговорът е налице.
      await i.deferUpdate().catch((err) => console.warn(`[formSession] deferUpdate: ${err?.code ?? ""} ${err?.message}`));
      if (first) await processAnswer(client, dmChannel, session, sessionKey, question, i.values.join(", "));
    });
  });

  typed.on("collect", (msg) => step(async () => {
    if (settled) return;
    const content = msg.content.trim();
    const word = content.toLowerCase();
    // „cancel“ е преди опциите (обещан е „по всяко време“); „skip“ е след тях — може да е опция.
    if (word === "cancel") {
      settle();
      await endSession(session, sessionKey);
      await dmChannel.send(t("form.cancelled", lang));
      return;
    }
    const choice = choices.find((c) => c === content) ?? choices.find((c) => c.trim().toLowerCase() === word);
    if (choice !== undefined || (word === "skip" && !question.required)) {
      if (settle()) await processAnswer(client, dmChannel, session, sessionKey, question, choice ?? "");
      return;
    }
    await dmChannel.send(t(word === "skip" ? "form.requiredWarning" : "form.useMenu", lang));
  }));

  picked.on("end", (_, reason) => {
    if (!settle()) return; // отговорено или прекратено
    void step(async () => {
      await endSession(session, sessionKey);
      if (reason === "time") await dmChannel.send(t("form.timeout", lang));
    });
  });
}

async function sendTextQuestion(client, dmChannel, session, sessionKey, question) {
  const lang = session.lang || "en";
  const collector = dmChannel.createMessageCollector({
    filter: (m) => m.author.id === session.userId,
    time: SESSION_TIMEOUT_MS,
    max: 1,
  });

  collector.on("collect", (msg) => guardStep(dmChannel, session, sessionKey, async () => {
    const content = msg.content.trim();

    if (content.toLowerCase() === "cancel") {
      await endSession(session, sessionKey);
      await dmChannel.send(t("form.cancelled", lang));
      return;
    }

    if (content.toLowerCase() === "skip") {
      if (question.required) {
        await dmChannel.send(t("form.requiredWarning", lang));
        await sendQuestion(client, dmChannel, session, sessionKey);
        return;
      }
      await processAnswer(client, dmChannel, session, sessionKey, question, "");
      return;
    }

    // Т18: задължителен текстов въпрос не приема празен отговор само с прикачен
    // файл (`content` е празен, а съобщението има attachments).
    if (!content && question.required) {
      await dmChannel.send(t("form.requiredWarning", lang));
      await sendQuestion(client, dmChannel, session, sessionKey);
      return;
    }

    if (question.minLength && content.length < question.minLength) {
      await dmChannel.send(t("form.tooShort", lang, { min: question.minLength }));
      await sendQuestion(client, dmChannel, session, sessionKey);
      return;
    }

    if (question.maxLength && content.length > question.maxLength) {
      await dmChannel.send(t("form.tooLong", lang, { max: question.maxLength }));
      await sendQuestion(client, dmChannel, session, sessionKey);
      return;
    }

    // Appy.bot-style regex validation
    // ReDoS защита (OWASP A05): validationRegex идва от конфигурацията на формата,
    // а `content` е необработен потребителски вход в споделен bot процес. Зъл
    // (или просто лош) шаблон + дълъг вход може да предизвика катастрофичен
    // backtracking и да блокира event loop-а за всички сървъри.
    //
    // Защита на два слоя (без тежка зависимост като re2):
    //   1) Твърд кап на входа (~64 знака) — на толкова кратък вход дори
    //      експоненциален backtracking (напр. `(a+)+$`) свършва мигновено.
    //   2) Отхвърляме опасни шаблони при приемане: вложени quantifier-и
    //      (група с * / + / {n,}, последвана от * / + / {n,}) са класическият
    //      катастрофичен backtracking. По-добре да откажем шаблона, отколкото
    //      да блокираме event loop-а.
    // Малформиран шаблон се хваща от try/catch.
    if (question.validationRegex) {
      const verdict = await validateAnswerAgainstRegex(question, content);
      if (!verdict.ok) {
        await dmChannel.send(
          t("form.invalidFormat", lang, { reason: question.validationMessage || t("form.invalidFormatDefault", lang) })
        );
        await sendQuestion(client, dmChannel, session, sessionKey);
        return;
      }
    }

    await processAnswer(client, dmChannel, session, sessionKey, question, content);
  }));

  collector.on("end", async (_, reason) => {
    if (reason === "time") {
      await endSession(session, sessionKey).catch(() => {});
      dmChannel.send(t("form.timeout", lang)).catch(() => {});
    }
  });
}

// ─── Answer processing ────────────────────────────────────────────────────────

async function processAnswer(client, dmChannel, session, sessionKey, question, answer) {
  session.answers[question.id] = answer;
  // Logic branching: if this answer has a mapped next question, jump to it
  const branches =
    question.branches && typeof question.branches === "object" ? question.branches : {};
  const nextQuestionId = answer ? branches[answer] : null;

  if (nextQuestionId) {
    const branchIndex = session.questions.findIndex((q) => q.id === nextQuestionId);
    session.currentIndex = branchIndex !== -1 ? branchIndex : session.currentIndex + 1;
  } else {
    session.currentIndex++;
  }

  // Persist updated session (currentIndex + new answer). Ключалката се подновява със сесията —
  // иначе след 15 мин попълване изтичаше и втора форма можеше да тръгне в същите ЛС.
  await sessionStore.set(sessionKey, session);
  await sessionStore.set(`lock:${session.userId}`, { formId: session.form.id, boot: BOOT_ID });

  await sendQuestion(client, dmChannel, session, sessionKey);
}

// ─── Session completion ───────────────────────────────────────────────────────

async function finishSession(client, dmChannel, session, sessionKey) {
  await endSession(session, sessionKey);
  const lang = session.lang || "en";

  // ПОТВЪРЖДАВАМЕ СЛЕД ПОДАВАНЕТО, не преди.
  //
  // ДЕФЕКТЪТ (Кодаджията, одит кръг 2, 07.08.2026): „Формулярът е изпратен“ се
  // пращаше ПЪРВО, а самото подаване чак после — и ако сървърът го откажеше
  // (затворена форма, изчерпан таван, активен cooldown — правила, за които
  // клиентът ПЛАЩА), отказът се гълташе в общ catch. Кандидатът виждаше зелена
  // отметка за кандидатура, която не съществува, а екипът не получаваше нищо.
  // Платената функция работеше, а човекът срещу нея беше излъган.
  if (!usesTicketFlow(session)) {
    // Кандидатура или формуляр без реален панел (`/form spawn`, `/apply`):
    // отговорите се записват като подаване, за да не се губят.
    const result = await handleApplicationSubmission(client, session);
    if (result && !result.ok) {
      await dmChannel.send({
        embeds: [{ title: t("form.submitFailed", lang), description: rejectionText(result, lang), color: DANGER }],
      }).catch(() => {});
      return;
    }
  } else {
    // Т1: тикет по ЕДИНИЯ път (същият като бутон без формуляр). Отказът (лимит,
    // врата, права) е показан на човека от самия път — не твърдим „подадено“.
    const opened = await openTicketFromForm(client, session, buildDmContext(client, session, dmChannel));
    if (!opened.ok) return;
  }

  // Формата вече е подадена: затворени междувременно ЛС не са провал на подаването.
  await dmChannel.send({
    embeds: [{
      title: t("form.submittedTitle", lang),
      description: t("form.submittedBody", lang),
      color: SUCCESS,
    }],
  }).catch((err) => console.warn(`[form] потвърждението не стигна: ${err?.code ?? ""} ${err?.message}`));
}

// ─── Shared finishing path (also used by the modal submit handler — v2.9) ────
// Same branching finishSession() uses below, minus the DM-only "thank you"
// send: the modal path acks with its own ephemeral confirmation instead.
export async function submitFormAnswers(client, session, ctx = null) {
  if (!usesTicketFlow(session)) {
    // Връща `{ok:false, code}` при отказ по правило — викащият ТРЯБВА да го
    // покаже, иначе кандидатът вижда потвърждение за нищо. (Одит кръг 2)
    const r = await handleApplicationSubmission(client, session);
    return r?.ok ? { ...r, kind: "application" } : r;
  }
  const opened = await openTicketFromForm(client, session, ctx);
  return { ok: true, kind: "ticket", opened: opened.ok };
}

/**
 * Т1: ТИКЕТ ли е резултатът на формуляра? Преди: условието беше
 * `!panel.categoryId`, а таблото пише само `categoryOpenId` — всеки нов панел с
 * формуляр на бутон записваше отговорите като Application („подадено“) и не
 * отваряше тикет. Критерият е реален панел (с `id`) и формуляр, който не е
 * кандидатура; категорията не е условие (няма категория → корен на сървъра).
 */
export function usesTicketFlow(session) {
  return !session.form?.isApplication && !!session.panel?.id;
}

/**
 * Контекст, който прилича на interaction за `createTicketFromPanel` в DM сесията
 * (токенът на оригиналния interaction може да е изтекъл, а сесията е в Redis).
 * `editReply` праща в ЛС. Езикът е този на сесията.
 */
export function buildDmContext(client, session, dmChannel) {
  const guild = client.guilds.cache.get(session.guildId);
  const member = guild?.members?.cache?.get(session.userId);
  return {
    client,
    guild,
    guildId: session.guildId,
    user: member?.user || client.users.cache.get(session.userId) || { id: session.userId, username: "user", tag: "user" },
    member,
    channelId: session.channelId,
    channel: client.channels.cache.get(session.channelId),
    locale: session.lang,
    id: `dm:${session.userId}`,
    editReply: (payload) => dmChannel.send(typeof payload === "string" ? { content: payload } : payload),
  };
}

// ─── Ticket from form ─────────────────────────────────────────────────────────

/**
 * Тикет от формуляр: същият път като бутон без формуляр (`createTicketFromPanel`)
 * — ред в базата, номер, Close/Claim, лимит преди канал, врата — с отговорите
 * като `formAnswers`. Заменя `handleTicketFromForm`, който създаваше канала
 * ПЪРВО, игнорираше `MAX_TICKETS_REACHED` и оставяше канал без ред в базата.
 * @returns {Promise<{ok:boolean}>}
 */
export async function openTicketFromForm(client, session, ctx) {
  const guild = client.guilds.cache.get(session.guildId) || await client.guilds.fetch(session.guildId).catch(() => null);
  if (!guild) return { ok: false };

  let interactionLike = ctx;
  if (interactionLike && !interactionLike.guild) interactionLike = { ...interactionLike, guild };
  if (interactionLike && !interactionLike.member) {
    const member = await guild.members.fetch(session.userId).catch(() => null);
    interactionLike = { ...interactionLike, member, user: member?.user || interactionLike.user };
  }
  if (!interactionLike?.member) return { ok: false };

  // Двойки [въпрос, отговор] по реда на въпросите, без празните. Не обект: два въпроса с еднакъв
  // текст делят един ключ и първият отговор изчезваше (Д11).
  const formAnswers = (session.questions || [])
    .map((q) => [q.label || q.id, String(session.answers?.[q.id] ?? "")])
    .filter(([, a]) => a.trim() !== "");

  // Динамичен импорт: interactionCreate.js ползва този модул статично (без цикъл при зареждане).
  const { createTicketFromPanel } = await import("../events/interactionCreate.js");
  try {
    const r = await createTicketFromPanel(interactionLike, session.panel, formAnswers);
    return { ok: !!r?.ok };
  } catch (err) {
    console.error("Failed to create ticket from form:", err?.message);
    await interactionLike.editReply?.(t("error.ticketCreateFailed", session.lang || "en")).catch?.(() => {});
    return { ok: false };
  }
}

// ─── Application submission ───────────────────────────────────────────────────

/** Текстът на отказа от вратата на формата или null. Без член (напуснал) → отказ. */
async function applicationGateDenial(client, session) {
  const settings = formGateSettings(session.form);
  if (!hasAccessGate(settings)) return null;
  const guild = client.guilds?.cache?.get(session.guildId)
    || await client.guilds?.fetch?.(session.guildId).catch(() => null);
  const member = guild ? await guild.members.fetch(session.userId).catch(() => null) : null;
  const gate = checkAccessGate({ member, settings, lang: session.lang || "en" });
  return gate.allowed ? null : gate.message;
}

/**
 * @returns {Promise<{ok:true}|{ok:false, code?:string, remainingSeconds?:number}>}
 *   Отказът се ВРЪЩА, за да може викащият да каже на човека какво е станало.
 */
async function handleApplicationSubmission(client, session) {
  // 3.12 (ревю): вратата пак при подаване — член, получил забранена роля по време на
  // DM сесията (до 15 мин), не подава. Членът се взима само ако формата има врата.
  const denied = await applicationGateDenial(client, session);
  if (denied) return { ok: false, code: "ACCESS_DENIED", error: denied };
  try {
    // Step 1: Create the application record first to get its real DB ID.
    // We pass null for reviewMessageId — we'll update it after posting the embed.
    const result = await submitApplication(
      session.guildId,
      session.form.id,
      session.userId,
      session.answers,
      null,  // reviewMessageId updated below
      null   // reviewChannelId updated below
    );

    // Правилата на формата (затворена · cooldown · таван) са ПЛАТЕНА функция.
    // Отказът трябва да стигне до кандидата, не до лога. (Одит кръг 2)
    if (!result.ok) return result;
    const application = result.application;

    if (!application?.id) {
      console.error("submitApplication returned no ID");
      return { ok: false, code: "UNKNOWN" };
    }

    // Step 2: Post review embed in the server using the REAL application ID.
    const reviewChannelId = session.form.reviewChannelId;
    const guild = client.guilds.cache.get(session.guildId);
    if (!reviewChannelId) {
      // Записана е, но няма къде да се покаже. Преди: тихо `ok` — кандидатът чуваше
      // „подадена е“, а екипът не научаваше никога (одит 15.12.2026).
      await warnUnpostableReview(guild, session, "app.review.logNoChannel");
      return { ok: true };
    }

    // Cross-tenant guard: reviewChannelId е нескопиран потребителски вход
    // (forms.js createFormSchema го приема като гол z.string()). Глобалният
    // channel кеш резолвва канал в ЧУЖД guild → кандидатура с лични данни би
    // се публикувала в чужд сървър. Резолвваме В РАМКИТЕ на guild-а на сесията
    // и проверяваме принадлежността, преди да пуснем PII навън. Одит 11.08.2026.
    const reviewChannel = guild
      ? await guild.channels.fetch(reviewChannelId).catch(() => null)
      : null;
    if (!reviewChannel) {
      console.error(`Review channel ${reviewChannelId} not found in guild ${session.guildId}`);
      // Записана Е — липсва само съобщението за екипа. Екипът трябва да го научи
      // (Т10): преди кандидатурата потъваше тихо и броеше срещу лимита.
      await warnUnpostableReview(guild, session);
      return { ok: true };
    }

    // Т10: от тук нататък кандидатурата Е записана. Провал при публикуването не е
    // „неуспех“ за кандидата — иначе чува „опитай пак“, а при лимит 1 няма втори
    // опит и екипът не вижда нищо. Човекът чува „подадена е“, екипът — предупреждение.
    let msg;
    let discordUserName = null; // за името на нишката (А15)
    let tooLong = false;        // А20: отговорите не се побират цели → отиват в нишката (А22/А23)
    let reviewLang = "en";      // езикът на сървъра — за бележката и пълните отговори (А21/А22)
    try {
      const discordUser = await client.users.fetch(session.userId);
      discordUserName = discordUser?.username || null;
      // А5: „Joined server“ — членът се търси в СЪЩИЯ сървър; няма го → редът отпада.
      // Липсващ член (или кеш без members) не спира публикуването — само редът липсва.
      const member = await Promise.resolve()
        .then(() => guild.members.fetch(session.userId))
        .catch(() => null);

      reviewLang = await resolveLangForGuild(session.guildId); // кеширан; при грешка — "en"
      const built = buildReviewEmbed(
        application,           // contains real .id used for button customIds
        session.form.name,
        discordUser,
        session.questions,
        { guildId: session.guildId, member, startedAt: session.startedAt, submittedAt: Date.now(), lang: reviewLang },
      );
      const { embeds, components } = built;
      tooLong = built.tooLong;

      // Ролите за известяване от настройката на формуляра (`pingRoleIds`) — досега
      // настройката беше мъртва. Само роли на ТОЗИ сървър; `allowedMentions` пуска
      // точно тях и нищо друго (без @everyone през текст на отговор).
      const pingRoles = (application.pingRoleIds || []).filter((id) => guild.roles.cache.has(id));
      msg = await reviewChannel.send({
        embeds,
        components,
        ...(pingRoles.length && {
          content: pingRoles.map((id) => `<@&${id}>`).join(" "),
          allowedMentions: { roles: pingRoles },
        }),
      });
    } catch (err) {
      console.error(`Review message for application ${application.id} could not be posted: ${err?.message}`);
      await warnUnpostableReview(guild, session);
      return { ok: true };
    }

    // Step 3: Update the application with the Discord message reference. Д8: кандидатурата е записана
    // и публикувана — провал тук (втори опит, после лог) не е „неуспех“ за кандидата.
    const saveRef = () => updateApplicationReviewMessage(application.id, msg.id, reviewChannelId);
    await saveRef().catch(saveRef).catch((err) =>
      console.error(`[applications] съобщението за преглед на ${application.id} не се записа: ${err?.message}`));

    // А15/А16 (3.14.0): „Направи нишка към всяка кандидатура като Appy“ — публична нишка от
    // съобщението за обсъждане в екипа. Не се чака: кандидатурата е подадена и потвърждението не
    // бива да виси заради второстепенна заявка (429). Без правото или при грешка — тихо, не хвърля.
    const threadP = startApplicationThread(msg, {
      channel: reviewChannel,
      guild,
      username: discordUserName,
      formName: session.form.name,
    });
    // А22–А24 (3.15.0): твърде дълга кандидатура — пълните отговори в нишката (или в канала, ако
    // нишка няма). Не се чака: кандидатът получава потвърждението веднага; грешка → само лог.
    if (tooLong) {
      // Същите отговори като в embed-а: записаните от бекенда (резерв — сесията). Строят се в
      // `.then` — грешка там е само лог, никога провал на вече публикуваната кандидатура (А24).
      void threadP
        .then((thread) => postFullAnswers({
          thread, channel: reviewChannel, guild,
          payloads: fullAnswersMessages(session.questions, application.answers ?? session.answers,
            { lang: reviewLang, formName: session.form.name, applicantId: session.userId }),
        }))
        .catch((err) => console.warn(`[applications] пълните отговори не се публикуваха: ${err?.message}`));
    }
    return { ok: true };
  } catch (err) {
    console.error("Failed to submit application:", err.message);
    return { ok: false, code: "ERROR" };
  }
}

/**
 * Т10: кандидатурата е записана, но съобщението за преглед не може да се
 * публикува (изтрит канал, липсващи права). Предупреждение в лог канала на
 * сървъра, на езика на сървъра. Никога не хвърля — това е известие, не работа.
 */
async function warnUnpostableReview(guild, session, key = "app.review.logUnpostable") {
  if (!guild) return;
  try {
    const server = await getServer(guild.id);
    if (!server?.logChannelId) return;
    const logChannel = await guild.channels.fetch(server.logChannelId).catch(() => null);
    if (!logChannel?.send) return;
    await logChannel.send({
      content: t(key, server.language || "en", { user: `<@${session.userId}>` }),
      allowedMentions: { parse: [] },
    });
  } catch (err) {
    console.warn(`[applications] предупреждението за непубликуван преглед не стигна до екипа: ${err?.message}`);
  }
}

/**
 * Съобщението, което кандидатът вижда при ОТКАЗ по правило на формата.
 * Езикът е този на сесията — отказът е част от продукта, не техническа грешка.
 */
export function rejectionText(result, lang) {
  switch (result.code) {
    case "FORM_CLOSED":
      return t("form.closedByAdmin", lang);
    case "MAX_SUBMISSIONS":
      return t("form.maxSubmissionsReached", lang);
    case "COOLDOWN":
      return t("form.cooldownActive", lang, { time: formatRemaining(result.remainingSeconds) });
    default:
      // Непозната причина → не измисляме. Общият текст е по-честен от грешен.
      return result.error || t("form.submitFailed", lang);
  }
}

/**
 * Оставащото време в компактен, ЕЗИКОВО НЕУТРАЛЕН вид („45s“ · „12m“ · „3h“ ·
 * „2d“), защото се вмъква в `{{time}}` на `form.cooldownActive`, който вече е
 * преведен на 8-те езика. Нарочно НЕ въвеждаме четири нови ключа × 8 локала за
 * имена на единици — това е дълг, който после се разсинхронизира.
 */
function formatRemaining(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.ceil(s / 60)}m`;
  if (s < 86400) return `${Math.ceil(s / 3600)}h`;
  return `${Math.ceil(s / 86400)}d`;
}
