-- v68 — еднократно чистене на Discord потребителските имена в одита и в ръчните плащания (3.18.1).
--
-- САМО ДАННИ, схемата НЕ се сменя. Преди 3.18.1 ботът подаваше потребителското име на проверяващия
-- кандидатури (`reviewerTag`) и то влизаше в "actorTag" — и до ID-то на познат актьор, и само (без ID)
-- при проверяващ без акаунт в таблото. Текстовете за `/privacy delete` казват, че в одита остава само
-- числото; от 3.18.1 writeAudit не записва име, когато ID-то е известно (lib/auditLog.js).
--   1. Познат актьор ("actorId" е попълнено): името отпада — ID-то е достатъчно.
--   2. Непознат проверяващ на кандидатура: ID-то идва от самата кандидатура ("reviewerId") → 'discord:<id>'.
--   3. Остатъкът (непознат човек без ID) → 'discord:unknown'.
-- Системните етикети (само главни букви, цифри и „_“: SYSTEM, BOT, STRIPE, SYSTEM_DUNNING_JOB …) и вече
-- записаните 'discord:<id>' не се пипат.
--   4. (трето ревю, K2/R2) Админ конзолата пишеше и в metadata потребителското име на админа
--      (grantedBy, changedBy, deletedBy, purgedBy, resetBy, sentBy), а при USER_DELETED — и името на
--      изтрития потребител (username). Ключовете отпадат САМО при тези действия (другаде, напр. в
--      уебхука TICKET_DELETE, deletedBy е ID); актьорът остава по "actorId".
--   5. Описанието на ръчните плащания (payment_logs, status 'manual_grant'): „Manually granted by <име>“ и
--      „Plan "<план>" manually set by <име>“ → „… by an admin“; причината след първото „ — “ остава.
--      Discord потребителските имена са без интервали, затова първото „ — “ след името е разделителят.
--   6. (четвърти кръг, RR3) SECURITY_ADMIN_IP_DENIED пазеше целия адрес в metadata.path — с query частта
--      (напр. търсено име в админ конзолата). Остава само пътят, както в новите записи (adminIpAllowlist.js).
-- Идемпотентна: след първия пуск условията не съвпадат.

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

UPDATE "audit_logs"
SET "metadata" = "metadata" - 'grantedBy' - 'changedBy' - 'deletedBy' - 'purgedBy' - 'resetBy' - 'sentBy'
WHERE "action" IN ('PREMIUM_GRANTED_MANUAL', 'PREMIUM_REVOKED_MANUAL', 'PLAN_CHANGED_MANUAL', 'SERVER_EDITED_ADMIN',
                   'SERVER_DELETED', 'USER_DELETED', 'PAYMENT_LOG_DELETED', 'AUDIT_LOG_PURGE', 'SERVER_RESET', 'ADMIN_BROADCAST')
  AND jsonb_typeof("metadata") = 'object'
  AND "metadata" ?| ARRAY['grantedBy', 'changedBy', 'deletedBy', 'purgedBy', 'resetBy', 'sentBy'];

UPDATE "audit_logs"
SET "metadata" = "metadata" - 'username'
WHERE "action" = 'USER_DELETED'
  AND jsonb_typeof("metadata") = 'object'
  AND "metadata" ? 'username';

UPDATE "payment_logs" p
SET "description" = m."prefix" || 'an admin'
  || CASE WHEN strpos(m."rest", ' — ') > 0 THEN substr(m."rest", strpos(m."rest", ' — ')) ELSE '' END
FROM (
  SELECT "id",
         substring("description" from '^(Manually granted by |Plan "[^"]*" manually set by )') AS "prefix",
         regexp_replace("description", '^(Manually granted by |Plan "[^"]*" manually set by )', '') AS "rest"
  FROM "payment_logs"
  WHERE "status" = 'manual_grant'
) m
WHERE p."id" = m."id"
  AND m."prefix" IS NOT NULL
  AND m."rest" NOT LIKE 'an admin%';

UPDATE "audit_logs"
SET "metadata" = jsonb_set("metadata", '{path}', to_jsonb(split_part(split_part("metadata"->>'path', '#', 1), '?', 1)))
WHERE "action" = 'SECURITY_ADMIN_IP_DENIED'
  AND jsonb_typeof("metadata") = 'object'
  AND jsonb_typeof("metadata"->'path') = 'string'
  AND "metadata"->>'path' ~ '[?#]';

COMMIT;
