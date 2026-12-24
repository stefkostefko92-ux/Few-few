-- v66 — съответствие с Discord и GDPR (3.18.0, docs/AGENCY_REMOVAL_SPEC.md, раздел К19).
--
-- Две нови nullable колони (безопасни при връщане към стар код), срок за съществуващите линкове към
-- транскрипти (К5) и еднократен изход на всички от таблото (К7.4). Повторяема: ADD COLUMN IF NOT EXISTS,
-- а UPDATE пипа само редове без срок.

BEGIN;

-- К1.1: от кога сървърът е без право на White-label (часовникът на унищожаването на токена).
ALTER TABLE "servers" ADD COLUMN IF NOT EXISTS "customBotIdleSince" TIMESTAMP(3);

-- К5: срок на линка към транскрипта.
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "archiveTokenExpiresAt" TIMESTAMP(3);

-- Съществуващите токени получават 30 дни от деня на миграцията (оповестяване + срок).
UPDATE "tickets" SET "archiveTokenExpiresAt" = CURRENT_TIMESTAMP + INTERVAL '30 days'
WHERE "archiveToken" IS NOT NULL AND "archiveTokenExpiresAt" IS NULL;

-- К7.4: еднократен изход — трием сесиите на таблото и пазения OAuth токен.
DELETE FROM "express_sessions";
DELETE FROM "sessions";

COMMIT;
