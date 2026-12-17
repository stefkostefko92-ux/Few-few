-- v69 (3.18.4) — кой е затворил тикета, за „Closed by“ в HTML транскрипта (заявка на собственика,
-- 17.12.2026). Адитивна: нова колона, по подразбиране NULL. Заварените затворени тикети остават
-- с NULL — транскриптът им просто няма карта „Closed by“ (не можем да ги различим от автоматично
-- затворените). Изтрит акаунт → SET NULL, както при assigneeId.

ALTER TABLE "tickets" ADD COLUMN "closedById" TEXT;
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_closedById_fkey"
  FOREIGN KEY ("closedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "tickets_closedById_idx" ON "tickets"("closedById");
