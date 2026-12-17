-- v67 — еднократно чистене на открития свободен текст в audit_logs (3.18.0, RT1).
--
-- ТОЛКОВА ДАННИ, схемата НЕ се сменя. Решение на собственика (17.12.2026): няма действащи клиенти,
-- текстът се маха при деплоя. Самият текст е запечатан в източника (Ticket.closeReason,
-- Application.reviewNote) — тук се губи само откритото копие в одита.
--   TICKET_CLOSED, TICKET_AUTO_CLOSED:   metadata.reason → hasReason
--   APPLICATION_APPROVED, APPLICATION_DENIED: metadata.note → hasNote
-- TICKET_ESCALATED НЕ се пипа (причината от /escalate вече се пише запечатана и се отваря при показване).
-- Идемпотентна: след първия пуск ключът го няма, условието `metadata ? 'ключ'` не съвпада.
-- jsonb_typeof гарантира, че се пипат само JSON обекти (`?` върху масив би търсил низ-елемент).

BEGIN;

UPDATE "audit_logs"
SET "metadata" = ("metadata" - 'reason') || jsonb_build_object('hasReason', COALESCE("metadata"->>'reason', '') <> '')
WHERE "action" IN ('TICKET_CLOSED', 'TICKET_AUTO_CLOSED')
  AND jsonb_typeof("metadata") = 'object'
  AND "metadata" ? 'reason';

UPDATE "audit_logs"
SET "metadata" = ("metadata" - 'note') || jsonb_build_object('hasNote', COALESCE("metadata"->>'note', '') <> '')
WHERE "action" IN ('APPLICATION_APPROVED', 'APPLICATION_DENIED')
  AND jsonb_typeof("metadata") = 'object'
  AND "metadata" ? 'note';

COMMIT;
