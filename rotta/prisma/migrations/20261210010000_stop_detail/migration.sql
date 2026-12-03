-- Детайлът на спирката (SPEC инв. 86): изискванията, метрите от пода, „Letta“. Само добавя — заварените редове
-- получават празен списък и NULL.
CREATE TYPE "StopNeed" AS ENUM ('TAIL_LIFT', 'PALLET_JACK', 'CRANE', 'FORKLIFT', 'REFRIGERATED');

ALTER TABLE "Stop" ADD COLUMN "needs" "StopNeed"[] DEFAULT ARRAY[]::"StopNeed"[],
ADD COLUMN "loadingDm" INTEGER,
ADD COLUMN "readAt" TIMESTAMP(3),
ADD COLUMN "readVersion" INTEGER;

ALTER TABLE "CommessaStop" ADD COLUMN "needs" "StopNeed"[] DEFAULT ARRAY[]::"StopNeed"[],
ADD COLUMN "loadingDm" INTEGER;

ALTER TABLE "Stop" ADD CONSTRAINT "Stop_loadingDm_check" CHECK ("loadingDm" IS NULL OR "loadingDm" BETWEEN 1 AND 136);
ALTER TABLE "CommessaStop" ADD CONSTRAINT "CommessaStop_loadingDm_check" CHECK ("loadingDm" IS NULL OR "loadingDm" BETWEEN 1 AND 136);
ALTER TABLE "Stop" ADD CONSTRAINT "Stop_read_check" CHECK (("readAt" IS NULL) = ("readVersion" IS NULL) AND ("readVersion" IS NULL OR "readVersion" >= 0));
