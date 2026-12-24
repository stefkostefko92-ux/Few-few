-- POD по имейл до клиента (SPEC инв. 56).
ALTER TABLE "Customer" ADD COLUMN "podEmail" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Stop" ADD COLUMN "proofsExpected" INTEGER;
ALTER TABLE "Stop" ADD COLUMN "podEmailedAt" TIMESTAMP(3);
ALTER TABLE "Stop" ADD CONSTRAINT "Stop_proofsExpected_check"
  CHECK ("proofsExpected" IS NULL OR "proofsExpected" BETWEEN 0 AND 50);
