#!/usr/bin/env node
// backend/scripts/agency-sunset.mjs
// 3.18.0 — еднократна стъпка ПРЕДИ миграция v65 (спец docs/AGENCY_REMOVAL_SPEC.md, раздел А).
//
// Какво прави: за всяка агенция с Stripe абонамент насрочва края на абонамента
// (`cancel_at_period_end: true`), записва докога е платено в `agencies."accessUntil"`
// (миграцията го превръща в безплатен White-label грант) и оставя одит ред.
//
// Какво НИКОГА не прави (А9, решение б на собственика): не връща пари, не таксува,
// не отменя веднага. Извикванията с ефект в Stripe са само две:
//   • `subscriptions.update` с константен `{ cancel_at_period_end: true }` и ключ за
//     идемпотентност по абонамента — Stripe връща грешка при същия ключ с други
//     параметри, затова те не се менят никога;
//   • MO3 (решение на собственика 17.12.2026 — анулиране): при статус past_due, unpaid
//     или incomplete `invoices.voidInvoice` за всяка ОТВОРЕНА фактура на абонамента
//     (ключ по фактурата). Анулирането не е refund и не е такса: затваря хостнатия
//     линк за плащане, за да не се вземат пари за места, които вече няма. Вече void
//     или paid фактура не се пипа (списъкът е само `status: "open"`).
//
// Защо суров SQL: Prisma клиентът след 3.18.0 вече няма модел Agency, а скриптът
// работи върху базата ПРЕДИ миграцията. Без `$transaction`: всеки абонамент е
// отделен и повторяем (GREATEST не връща дата назад, Stripe не насрочва втори път).
//
// Изход: 0 → миграцията може да тръгне; ≠ 0 → entrypoint-ът (`set -e`) спира контейнера,
// миграцията не е пускана, данните са цели. Всеки следващ рестарт след v65 е празен
// ход (таблицата я няма, А1).
//
// Употреба (entrypoint-ът го пуска сам):  node scripts/agency-sunset.mjs
//
// VP1 — режим само за четене (deploy.sh го пуска ПРЕДИ подмяната на контейнерите):
//   node scripts/agency-sunset.mjs --check
// Никога subscriptions.update, никога invoices.voidInvoice, никога запис в базата;
// MO3 — само брои отворените фактури, които основният режим би анулирал. Изход 0: таблицата agencies я
// няма (вече мигрирано), няма агенции с чакащ абонамент, или ключът е зададен и всеки
// чакащ абонамент се чете (липсващ в Stripe = ok с предупреждение). Иначе изход 1.
// Всеки ред на изхода почва с „[agency-sunset:check]“; ключът не се печата никога.
// Непознат аргумент → изход 2 без нищо пуснато (правописна грешка в --check не бива
// да пусне режима с ефект).
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { paidThroughFromSubscription } from "../src/lib/stripePaidThrough.js";

// Абонаментът вече е приключил — нищо за насрочване, нищо платено напред.
const ENDED_STATUSES = new Set(["canceled", "incomplete_expired"]);
// Текущият период НЕ е платен → платено-до е „сега“ (миграцията пак дава ≥ 30 дни).
const UNPAID_STATUSES = new Set(["past_due", "unpaid", "incomplete"]);

const iso = (d) => (d ? d.toISOString() : null);

/**
 * MO3 — всички ОТВОРЕНИ фактури на абонамента (страниране по starting_after).
 * Само четене; мрежа и 5xx се хвърлят (А7). Снимка с вече сменен статус се пропуска.
 */
async function listOpenInvoices(stripe, subscriptionId) {
  const out = [];
  let startingAfter;
  for (;;) {
    const page = await stripe.invoices.list({
      subscription: subscriptionId,
      status: "open",
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    const data = page?.data ?? [];
    out.push(...data.filter((i) => i?.status === "open"));
    if (!page?.has_more || !data.length) return out;
    startingAfter = data[data.length - 1].id;
  }
}

/** MO6 — окончателен отговор „такъв абонамент няма“ (не мрежа, не 5xx). */
const isMissing = (err) => err?.code === "resource_missing" || err?.statusCode === 404;

// Ключове и тайни никога не стигат до изхода: зададеният ключ и всичко с формата
// на Stripe ключ (sk_/rk_/pk_ + live/test) се скриват.
function redact(text) {
  let out = String(text ?? "");
  const key = process.env.STRIPE_SECRET_KEY;
  if (key) out = out.split(key).join("[скрит ключ]");
  return out
    .replace(/\b(sk|rk|pk)_(live|test)_[A-Za-z0-9*]+/g, "[скрит ключ]")
    .replace(/\bwhsec_[A-Za-z0-9*]+/g, "[скрит ключ]");
}

const AGENCIES_PENDING_SQL_NOTE = "planSource='stripe' AND stripeSubscriptionId IS NOT NULL";

/**
 * @returns {Promise<{ ok: boolean, tableMissing: boolean,
 *   results: Array<{ agencyId: string, subscriptionId: string, status: string,
 *     action: "scheduled"|"already-ending"|"ended", paidThrough: Date|null }>,
 *   errors: Array<{ agencyId: string|null, subscriptionId: string|null, message: string }> }>}
 */
export async function runAgencySunset({ prisma, stripe, log = console, now = new Date() }) {
  const results = [];
  const errors = [];

  // А1 — след v65 таблицата я няма: празен ход при всеки рестарт.
  const [reg] = await prisma.$queryRaw`SELECT to_regclass('public.agencies') IS NOT NULL AS present`;
  if (!reg?.present) {
    log.info("[agency-sunset] таблица agencies няма — нищо за правене.");
    return { ok: true, tableMissing: true, results, errors };
  }

  // А2 — само агенциите, платени през Stripe. Ръчните (подарени) нямат абонамент.
  const agencies = await prisma.$queryRaw`
    SELECT "id", "stripeSubscriptionId", "accessUntil"
    FROM "agencies"
    WHERE "planSource" = 'stripe' AND "stripeSubscriptionId" IS NOT NULL
    ORDER BY "id"`;
  if (!agencies.length) {
    log.info("[agency-sunset] няма агенции със Stripe абонамент — нищо за спиране.");
    return { ok: true, tableMissing: false, results, errors };
  }

  // А3 — без ключ не можем да спрем подновяването; миграцията нарочно не тръгва,
  // иначе абонаментите биха таксували за места, които вече не съществуват.
  if (!stripe) {
    const message =
      `STRIPE_SECRET_KEY липсва: ${agencies.length} Agency абонамента не могат да бъдат спрени — ` +
      "миграцията v65 нарочно не тръгва. Задай ключа и рестартирай контейнера.";
    log.error(`[agency-sunset] ✗ ${message}`);
    for (const a of agencies) {
      errors.push({ agencyId: a.id, subscriptionId: a.stripeSubscriptionId, message });
    }
    return { ok: false, tableMissing: false, results, errors };
  }

  for (const a of agencies) {
    const agencyId = a.id;
    const subscriptionId = a.stripeSubscriptionId;
    try {
      // А4 — актуалното състояние от Stripe, не от нашата таблица.
      // MO6 — абонамент, който го няма (resource_missing / 404), е приключил: няма
      // какво да се насрочва и нищо не е платено напред. Мрежа и 5xx се хвърлят (А7).
      let current;
      try {
        current = await stripe.subscriptions.retrieve(subscriptionId);
      } catch (err) {
        if (!isMissing(err)) throw err;
        current = { id: subscriptionId, status: "missing" };
      }
      let sub = current;
      let action;
      if (current.status === "missing" || ENDED_STATUSES.has(current.status)) {
        action = "ended";
      } else if (current.cancel_at_period_end === true) {
        action = "already-ending"; // А8 — вече насрочен (от нас или от клиента)
      } else {
        await stripe.subscriptions.update(
          subscriptionId,
          { cancel_at_period_end: true },
          { idempotencyKey: `agency-sunset-${subscriptionId}` },
        );
        // Stripe пази отговора на ключа ~24 ч: ако клиентът е върнал подновяването между
        // два пуска, повторният update връща стария отговор, без да насрочи нищо. Затова
        // успехът се доказва с ново четене, не с отговора на update (fail-closed по А7).
        sub = await stripe.subscriptions.retrieve(subscriptionId);
        if (sub.cancel_at_period_end !== true) {
          throw new Error(
            "след update абонаментът още не е насрочен за край (cancel_at_period_end ≠ true) — " +
            "вероятно повтор на стар отговор по ключа за идемпотентност; провери ръчно в Stripe",
          );
        }
        action = "scheduled";
      }

      // MO3 — неплатен период: отворените фактури се анулират (не refund, не такса).
      // Одит веднага след всяка, за да не се изгуби следата при провал на следваща.
      const voidedInvoices = [];
      if (action !== "ended" && UNPAID_STATUSES.has(sub.status)) {
        for (const inv of await listOpenInvoices(stripe, subscriptionId)) {
          await stripe.invoices.voidInvoice(inv.id, {}, { idempotencyKey: `agency-sunset-void-${inv.id}` });
          const voidMeta = {
            agencyId,
            subscriptionId,
            invoiceId: inv.id,
            amountDue: inv.amount_due ?? null,
            currency: inv.currency ?? null,
          };
          await prisma.$executeRaw`
            INSERT INTO "audit_logs" ("id", "actorTag", "action", "targetId", "metadata")
            VALUES (${randomUUID()}, 'SYSTEM_AGENCY_SUNSET', 'AGENCY_INVOICE_VOIDED', ${agencyId}, ${JSON.stringify(voidMeta)}::jsonb)`;
          voidedInvoices.push(inv.id);
          log.info(`[agency-sunset] ${subscriptionId} (${agencyId}): фактура ${inv.id} анулирана`);
        }
      }

      // А5 — докога е платено. Приключил → нищо; неплатен период → сега.
      let paidThrough = null;
      if (action !== "ended") {
        paidThrough = UNPAID_STATUSES.has(sub.status) ? now : paidThroughFromSubscription(sub);
      }

      // По-ранна дата никога не замества по-късна (GREATEST). Без дата → без запис:
      // GREATEST пренебрегва NULL и би оставил '-infinity' в колоната.
      if (paidThrough) {
        await prisma.$executeRaw`
          UPDATE "agencies"
          SET "accessUntil" = GREATEST(COALESCE("accessUntil", '-infinity'::timestamp), ${iso(paidThrough)}::timestamp(3))
          WHERE "id" = ${agencyId}`;
      }

      // А6 — одит ред за всеки абонамент (и при повторно пускане, А8).
      const metadata = {
        agencyId,
        subscriptionId,
        status: sub.status,
        paidThrough: iso(paidThrough),
        alreadyEnding: action !== "scheduled",
      };
      await prisma.$executeRaw`
        INSERT INTO "audit_logs" ("id", "actorTag", "action", "targetId", "metadata")
        VALUES (${randomUUID()}, 'SYSTEM_AGENCY_SUNSET', 'AGENCY_SUNSET_SCHEDULED', ${agencyId}, ${JSON.stringify(metadata)}::jsonb)`;

      results.push({ agencyId, subscriptionId, status: sub.status, action, paidThrough, voidedInvoices });
      log.info(`[agency-sunset] ${subscriptionId} (${agencyId}): ${action}, платено до ${iso(paidThrough) ?? "—"}`);
    } catch (err) {
      // А7 — един провал не спира останалите; накрая изходът е ≠ 0.
      const message = String(err?.message || err);
      errors.push({ agencyId, subscriptionId, message });
      log.error(`[agency-sunset] ✗ ${subscriptionId} (${agencyId}): ${message}`);
    }
  }

  if (errors.length) {
    log.error(
      `[agency-sunset] ✗ ${errors.length} абонамента не са обработени: ` +
      `${errors.map((e) => e.subscriptionId).join(", ")} — миграцията нарочно не тръгва.`,
    );
  }
  return { ok: errors.length === 0, tableMissing: false, results, errors };
}

/**
 * VP1 — проверка само за четене преди деплоя. Чете таблицата и абонаментите;
 * не вика subscriptions.update и не пише в базата. Същият суров SQL като основния
 * режим: новият Prisma клиент няма модел Agency.
 *
 * @returns {Promise<{ ok: boolean, tableMissing: boolean, pending: number,
 *   missing: string[], failed: Array<{ subscriptionId: string, message: string }> }>}
 */
export async function runAgencySunsetCheck({ prisma, stripe, log = console }) {
  const say = (level, msg) => {
    for (const line of redact(msg).split("\n")) log[level](`${CHECK_TAG} ${line}`);
  };
  const missing = [];
  const failed = [];
  let invoicesToVoid = 0;

  const [reg] = await prisma.$queryRaw`SELECT to_regclass('public.agencies') IS NOT NULL AS present`;
  if (!reg?.present) {
    say("info", "✓ таблица agencies няма — вече мигрирано, нищо за проверка.");
    return { ok: true, tableMissing: true, pending: 0, missing, failed, invoicesToVoid };
  }

  const agencies = await prisma.$queryRaw`
    SELECT "id", "stripeSubscriptionId"
    FROM "agencies"
    WHERE "planSource" = 'stripe' AND "stripeSubscriptionId" IS NOT NULL
    ORDER BY "id"`;
  if (!agencies.length) {
    say("info", `✓ няма агенции с чакащ абонамент (${AGENCIES_PENDING_SQL_NOTE}).`);
    return { ok: true, tableMissing: false, pending: 0, missing, failed, invoicesToVoid };
  }

  if (!stripe) {
    say("error", `✗ STRIPE_SECRET_KEY не е зададен, а ${agencies.length} агенции чакат спиране на абонамента — деплоят спира.`);
    return { ok: false, tableMissing: false, pending: agencies.length, missing, failed, invoicesToVoid };
  }

  for (const a of agencies) {
    const subscriptionId = a.stripeSubscriptionId;
    try {
      const sub = await stripe.subscriptions.retrieve(subscriptionId);
      say("info", `✓ ${subscriptionId} (${a.id}) се чете: статус ${sub?.status ?? "—"}.`);
      // MO3 — само брои; voidInvoice никога в този режим.
      if (UNPAID_STATUSES.has(sub?.status)) {
        const open = await listOpenInvoices(stripe, subscriptionId);
        invoicesToVoid += open.length;
        if (open.length) say("info", `• ${subscriptionId} (${a.id}): ${open.length} отворени фактури ще бъдат анулирани.`);
      }
    } catch (err) {
      if (isMissing(err)) {
        missing.push(subscriptionId);
        say("warn", `⚠ ${subscriptionId} (${a.id}) го няма в Stripe — sunset ще го отбележи като приключил.`);
        continue;
      }
      const message = String(err?.message || err);
      failed.push({ subscriptionId, message: redact(message) });
      say("error", `✗ ${subscriptionId} (${a.id}) не се чете: ${message}`);
    }
  }

  const ok = failed.length === 0;
  say(ok ? "info" : "error", ok
    ? `✓ ${agencies.length} чакащи абонамента се четат (липсващи: ${missing.length}).`
    : `✗ ${failed.length} от ${agencies.length} абонамента не се четат — деплоят спира.`);
  say("info", `MO3: ${invoicesToVoid} фактури биха се анулирали (past_due, unpaid, incomplete; само отворени).`);
  return { ok, tableMissing: false, pending: agencies.length, missing, failed, invoicesToVoid };
}

const CHECK_TAG = "[agency-sunset:check]";

// CLI — само при пряко изпълнение (`node scripts/agency-sunset.mjs`), не при import от тест.
// Node минава пътя на ESM модула през realpath, а argv[1] — не; без realpath тук при
// symlink-ната папка CLI частта тихо не тръгва, изходът е 0 и миграцията минава (fail-open).
function scriptPath(p) {
  try { return realpathSync(p); } catch { return p; }
}
const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(scriptPath(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const check = args.length === 1 && args[0] === "--check";
  if (args.length && !check) {
    // Fail-closed: непознат аргумент не пуска режима с ефект в Stripe.
    console.error(`[agency-sunset] ✗ непознат аргумент: ${redact(args.join(" "))} — само „--check“ или без аргументи.`);
    process.exit(2);
  }
  const tag = check ? CHECK_TAG : "[agency-sunset]";
  const fail = (err) => {
    for (const line of redact(err?.message || err).split("\n").filter((l) => l.trim())) {
      console.error(`${tag} ✗ ${line}`);
    }
  };
  let prisma = null;
  try {
    const { PrismaClient } = await import("@prisma/client");
    prisma = new PrismaClient({ errorFormat: "minimal" });
    let stripe = null;
    if (process.env.STRIPE_SECRET_KEY) {
      const { default: Stripe } = await import("stripe");
      // Същият пин като routes/stripe.js (= bundled ApiVersion на stripe SDK 22.3.0).
      stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: "2026-06-24.dahlia" });
    }
    const { ok } = check
      ? await runAgencySunsetCheck({ prisma, stripe })
      : await runAgencySunset({ prisma, stripe });
    process.exitCode = ok ? 0 : 1;
  } catch (err) {
    console.error(`${tag} ✗ стъпката се провали:`);
    fail(err);
    process.exitCode = 1;
  } finally {
    await prisma?.$disconnect().catch(() => {});
  }
}
