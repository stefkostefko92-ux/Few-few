-- v65 — Agency се маха изцяло, местата стават отделен безплатен White-label грант
-- (3.18.0, docs/AGENCY_REMOVAL_SPEC.md, раздел Б; решения а–г на собственика от 17.12.2026).
--
-- Преди тази миграция entrypoint-ът пуска scripts/agency-sunset.mjs: той насрочва края на
-- Stripe абонаментите и записва в agencies.accessUntil докога е платено. Тук от него става
-- грантът. Ако стъпката се провали, контейнерът спира и миграцията не се пуска.
--
-- Една транзакция: всичко или нищо. Повторяема (Б10): ADD/DROP с IF [NOT] EXISTS, а всичко,
-- което чете agencies или колоните agencyId, е в DO блок с проверка, че ги има. Така втори
-- пуск (вече без таблица) не пада, пази гранта и не дублира одита.
--
-- Времето е в UTC (NOW() AT TIME ZONE 'UTC'), както Prisma пише DateTime в TIMESTAMP(3).

BEGIN;

-- ─── Б1: колоните на гранта (nullable, независими от собствения план) ─────────
ALTER TABLE "servers" ADD COLUMN IF NOT EXISTS "grantPlan" TEXT;
ALTER TABLE "servers" ADD COLUMN IF NOT EXISTS "grantUntil" TIMESTAMP(3);
ALTER TABLE "servers" ADD COLUMN IF NOT EXISTS "grantReason" TEXT;
ALTER TABLE "servers" ADD COLUMN IF NOT EXISTS "grantRef" TEXT;

-- ─── Б2 + Б6: грант и одит за всеки сървър в ЖИВА агенция ────────────────────
-- Жива = active ИЛИ платено-до в бъдещето (и неактивна, но платена агенция дава грант).
-- grantUntil = по-късното от платеното и 30 дни от сега; ръчната (подарена) агенция
-- няма платено-до → 30 дни (решение г). grantRef = абонаментът, NULL при ръчна — нужен
-- за спор или refund след деплоя, когато таблицата вече я няма.
-- isPremium = true изрично: покрит ред може да е false след тих провал на синхрона,
-- а тогава метлата би анонимизирала тикетите му.
-- Б3: собствените колони (plan, planSource, billingInterval, stripe*, discord*,
-- accessUntil, gracePlan, archiveRetentionDays) не се пипат.
-- Б4: сървър в мъртва агенция не получава нищо — губи само връзката (Б8).
DO $$
DECLARE
  now_utc TIMESTAMP(3) := (NOW() AT TIME ZONE 'UTC');
BEGIN
  IF to_regclass('public.agencies') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'servers' AND column_name = 'agencyId') THEN
    UPDATE "servers" AS s
    SET "grantPlan"   = 'whitelabel',
        "grantUntil"  = GREATEST(COALESCE(a."accessUntil", now_utc), now_utc + INTERVAL '30 days'),
        "grantReason" = 'agency_ended',
        "grantRef"    = a."stripeSubscriptionId",
        "isPremium"   = true
    FROM "agencies" AS a
    WHERE s."agencyId" = a."id"
      AND (a."active" = true OR a."accessUntil" > now_utc);

    INSERT INTO "audit_logs" ("id", "serverId", "actorTag", "action", "targetId", "metadata", "createdAt")
    SELECT gen_random_uuid()::text, s."id", 'SYSTEM_MIGRATION', 'AGENCY_SEAT_MOVED', s."id",
           jsonb_build_object(
             'agencyId',     a."id",
             'agencyPlan',   a."plan",
             'agencySource', a."planSource",
             'grantUntil',   to_char(s."grantUntil", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
           ),
           now_utc
    FROM "servers" AS s
    JOIN "agencies" AS a ON a."id" = s."agencyId"
    WHERE (a."active" = true OR a."accessUntil" > now_utc);
  END IF;
END $$;

-- ─── Б5: остатъчни agency5/agency10 → whitelabel (същият ранг на правата) ────
-- Не трябва да ги има, но непознат план пада тихо във Free (planConfig).
UPDATE "servers" SET "plan" = 'whitelabel' WHERE "plan" IN ('agency5', 'agency10');
UPDATE "servers" SET "gracePlan" = 'whitelabel' WHERE "gracePlan" IN ('agency5', 'agency10');

-- ─── Б7: платежните записи на агенциите (решение в; фактурите остават в Stripe) ─
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'payment_logs' AND column_name = 'agencyId') THEN
    DELETE FROM "payment_logs" WHERE "agencyId" IS NOT NULL;
  END IF;
END $$;

ALTER TABLE "payment_logs" DROP CONSTRAINT IF EXISTS "payment_logs_agencyId_fkey";
DROP INDEX IF EXISTS "payment_logs_agencyId_idx";
ALTER TABLE "payment_logs" DROP COLUMN IF EXISTS "agencyId";

-- ─── Б8: връзката сървър → агенция и самата таблица ──────────────────────────
ALTER TABLE "servers" DROP CONSTRAINT IF EXISTS "servers_agencyId_fkey";
DROP INDEX IF EXISTS "servers_agencyId_idx";
ALTER TABLE "servers" DROP COLUMN IF EXISTS "agencyId";
DROP TABLE IF EXISTS "agencies";

-- Б9: audit_logs не се трият (вкл. WITHDRAWAL_CONSENT от агенционния checkout —
-- доказателство за съгласието на потребителя).

COMMIT;
