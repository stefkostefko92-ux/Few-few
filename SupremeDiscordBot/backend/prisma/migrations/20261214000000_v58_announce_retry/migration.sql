-- v58 — потвърдено обявяване на раздавания и анкети (одит за готовност, 14.12.2026).
-- Адитивна: две nullable колони + индекси. Вече приключилите се попълват със своя край,
-- иначе минутната задача „announce-retry“ би преобявила последните 24 ч история.

ALTER TABLE "giveaways" ADD COLUMN "announcedAt" TIMESTAMP(3);
ALTER TABLE "polls" ADD COLUMN "announcedAt" TIMESTAMP(3);

UPDATE "giveaways" SET "announcedAt" = "endedAt" WHERE "endedAt" IS NOT NULL;
UPDATE "polls" SET "announcedAt" = "closedAt" WHERE "closedAt" IS NOT NULL;

CREATE INDEX "giveaways_announcedAt_endedAt_idx" ON "giveaways"("announcedAt", "endedAt");
CREATE INDEX "polls_announcedAt_closedAt_idx" ON "polls"("announcedAt", "closedAt");
