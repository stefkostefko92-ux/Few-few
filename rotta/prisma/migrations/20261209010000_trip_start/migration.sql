-- Планът по часове (SPEC инв. 85): началото на курса по план, минутата от деня. Само добавя колона с NULL.
ALTER TABLE "Trip" ADD COLUMN "startMinute" INTEGER;

ALTER TABLE "Trip"
  ADD CONSTRAINT "Trip_startMinute_check" CHECK ("startMinute" IS NULL OR "startMinute" BETWEEN 0 AND 1439);
