-- Детайлът на спирката (SPEC инв. 86): изискванията, метрите от пода, „Letta“ (само видяната версия, без час;
-- изключена по подразбиране). Само добавя — заварените редове получават празен списък и NULL.
CREATE TYPE "StopNeed" AS ENUM ('TAIL_LIFT', 'PALLET_JACK', 'CRANE', 'FORKLIFT', 'REFRIGERATED');

ALTER TABLE "Stop" ADD COLUMN "needs" "StopNeed"[] DEFAULT ARRAY[]::"StopNeed"[],
ADD COLUMN "loadingDm" INTEGER,
ADD COLUMN "readVersion" INTEGER;

ALTER TABLE "CommessaStop" ADD COLUMN "needs" "StopNeed"[] DEFAULT ARRAY[]::"StopNeed"[],
ADD COLUMN "loadingDm" INTEGER;

ALTER TABLE "Stop" ADD CONSTRAINT "Stop_loadingDm_check" CHECK ("loadingDm" IS NULL OR "loadingDm" BETWEEN 1 AND 136);
ALTER TABLE "CommessaStop" ADD CONSTRAINT "CommessaStop_loadingDm_check" CHECK ("loadingDm" IS NULL OR "loadingDm" BETWEEN 1 AND 136);
ALTER TABLE "Stop" ADD CONSTRAINT "Stop_read_check" CHECK ("readVersion" IS NULL OR "readVersion" >= 0);

-- „Letta“ на фирмата: от кога важи и датата, на която шофьорите са получили информацията (т. 4-ter).
ALTER TABLE "Company" ADD COLUMN "readReceiptsSince" TIMESTAMP(3),
ADD COLUMN "readReceiptsNoticeDate" DATE;
ALTER TABLE "Company" ADD CONSTRAINT "Company_read_receipts_check" CHECK (("readReceiptsSince" IS NULL) = ("readReceiptsNoticeDate" IS NULL));
