#!/usr/bin/env node
// backend/scripts/agency-sunset.mjs
// 3.18.0 — еднократна стъпка ПРЕДИ миграция v65 (спец docs/AGENCY_REMOVAL_SPEC.md, раздел А).
//
// Какво прави: за всяка агенция с Stripe абонамент насрочва края на абонамента
// (`cancel_at_period_end: true`), записва докога е платено в `agencies."accessUntil"`
// (миграцията го превръща в безплатен White-label грант) и оставя одит ред.
//
// Какво НИКОГА не прави (А9, решение б на собственика): не връща пари, не таксува,
// не отменя веднага. Единственото извикване с ефект в Stripe е `subscriptions.update`
// с константен `{ cancel_at_period_end: true }` и ключ за идемпотентност по абонамента —
// Stripe връща грешка при същия ключ с други параметри, затова те не се менят никога.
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
      const current = await stripe.subscriptions.retrieve(subscriptionId);
      let sub = current;
      let action;
      if (ENDED_STATUSES.has(current.status)) {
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

      results.push({ agencyId, subscriptionId, status: sub.status, action, paidThrough });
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

// CLI — само при пряко изпълнение (`node scripts/agency-sunset.mjs`), не при import от тест.
// Node минава пътя на ESM модула през realpath, а argv[1] — не; без realpath тук при
// symlink-ната папка CLI частта тихо не тръгва, изходът е 0 и миграцията минава (fail-open).
function scriptPath(p) {
  try { return realpathSync(p); } catch { return p; }
}
const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(scriptPath(process.argv[1])).href;
if (isMain) {
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient({ errorFormat: "minimal" });
  let stripe = null;
  if (process.env.STRIPE_SECRET_KEY) {
    const { default: Stripe } = await import("stripe");
    // Същият пин като routes/stripe.js (= bundled ApiVersion на stripe SDK 22.3.0).
    stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: "2026-06-24.dahlia" });
  }
  try {
    const { ok } = await runAgencySunset({ prisma, stripe });
    process.exitCode = ok ? 0 : 1;
  } catch (err) {
    console.error("[agency-sunset] ✗ стъпката се провали:", err?.message || err);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
