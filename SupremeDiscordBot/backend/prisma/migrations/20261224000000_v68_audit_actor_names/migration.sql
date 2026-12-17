-- v68 — еднократно чистене на Discord потребителските имена в audit_logs."actorTag" (3.18.1, R3).
--
-- САМО ДАННИ, схемата НЕ се сменя. Преди 3.18.1 ботът подаваше потребителското име на проверяващия
-- кандидатури (`reviewerTag`) и то влизаше в "actorTag" — и до ID-то на познат актьор, и само (без ID)
-- при проверяващ без акаунт в таблото. Текстовете за `/privacy delete` казват, че в одита остава само
-- числото; от 3.18.1 writeAudit не записва име, когато ID-то е известно (lib/auditLog.js).
--   1. Познат актьор ("actorId" е попълнено): името отпада — ID-то е достатъчно.
--   2. Непознат проверяващ на кандидатура: ID-то идва от самата кандидатура ("reviewerId") → 'discord:<id>'.
--   3. Остатъкът (непознат човек без ID) → 'discord:unknown'.
-- Системните етикети (само главни букви, цифри и „_“: SYSTEM, BOT, STRIPE, SYSTEM_DUNNING_JOB …) и вече
-- записаните 'discord:<id>' не се пипат. Идемпотентна: след първия пуск условията не съвпадат.

BEGIN;

UPDATE "audit_logs"
SET "actorTag" = NULL
WHERE "actorId" IS NOT NULL
  AND "actorTag" IS NOT NULL
  AND "actorTag" !~ '^[A-Z][A-Z0-9_]*$';

UPDATE "audit_logs" a
SET "actorTag" = 'discord:' || ap."reviewerId"
FROM "applications" ap
WHERE a."actorId" IS NULL
  AND a."action" IN ('APPLICATION_APPROVED', 'APPLICATION_DENIED')
  AND a."targetId" = ap."id"
  AND ap."reviewerId" IS NOT NULL
  AND a."actorTag" IS NOT NULL
  AND a."actorTag" !~ '^[A-Z][A-Z0-9_]*$'
  AND a."actorTag" NOT LIKE 'discord:%';

UPDATE "audit_logs"
SET "actorTag" = 'discord:unknown'
WHERE "actorId" IS NULL
  AND "actorTag" IS NOT NULL
  AND "actorTag" !~ '^[A-Z][A-Z0-9_]*$'
  AND "actorTag" NOT LIKE 'discord:%';

COMMIT;
