-- v71 (3.19.0) — /privacy и личните данни в одита.
--
-- 1. Индекс по автора на съобщенията: /privacy info и /privacy delete търсят съобщенията на човек по
--    всички сървъри, а без индекс изтриването четеше цялата таблица, докато държи заключалката на архивите.
-- 2. Причината за блокиране на потребител излиза от одита (USER_BLACKLISTED: reason → hasReason): живее в
--    профила му, докато блокирането важи, а одитът се пази 2 години. Същият подход като v67; идемпотентно.
--    Схемата на одита НЕ се сменя.
CREATE INDEX IF NOT EXISTS "ticket_messages_authorId_idx" ON "ticket_messages"("authorId");

UPDATE "audit_logs"
SET "metadata" = ("metadata" - 'reason') || jsonb_build_object('hasReason', COALESCE("metadata"->>'reason', '') <> '')
WHERE "action" = 'USER_BLACKLISTED'
  AND jsonb_typeof("metadata") = 'object'
  AND "metadata" ? 'reason';
