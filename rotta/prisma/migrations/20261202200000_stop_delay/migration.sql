-- Сигнал „закъснение“ от шофьора (SPEC инв. 57).
ALTER TABLE "Stop" ADD COLUMN "delayReason" TEXT;
ALTER TABLE "Stop" ADD COLUMN "delayNote" TEXT;
ALTER TABLE "Stop" ADD COLUMN "delayAt" TIMESTAMP(3);
ALTER TABLE "Stop" ADD COLUMN "delayEtaAt" TIMESTAMP(3);
ALTER TABLE "Stop" ADD CONSTRAINT "Stop_delayReason_check"
  CHECK ("delayReason" IS NULL OR "delayReason" IN ('TRAFFIC', 'LOADING', 'VEHICLE', 'CUSTOMER', 'OTHER'));
ALTER TABLE "Stop" ADD CONSTRAINT "Stop_delayNote_check"
  CHECK ("delayNote" IS NULL OR char_length("delayNote") <= 500);
