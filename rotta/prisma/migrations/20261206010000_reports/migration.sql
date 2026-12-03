-- Сигналите на шофьора в офиса — „Segnalazioni“ (SPEC инв. 81).

-- CreateEnum
CREATE TYPE "ReportKind" AS ENUM ('DELAY', 'CHECKLIST', 'STOP_FAILED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "alertSound" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Report" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "stopId" UUID,
    "kind" "ReportKind" NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "meta" JSONB NOT NULL,
    "note" TEXT,
    "reportedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "takenAt" TIMESTAMP(3),
    "takenById" UUID,

    CONSTRAINT "Report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Report_companyId_takenAt_createdAt_idx" ON "Report"("companyId", "takenAt", "createdAt");

-- CreateIndex
CREATE INDEX "Report_driverId_idx" ON "Report"("driverId");

-- CreateIndex
CREATE INDEX "Report_tripId_idx" ON "Report"("tripId");

-- CreateIndex
CREATE INDEX "Report_stopId_idx" ON "Report"("stopId");

-- CreateIndex
CREATE INDEX "Report_takenById_idx" ON "Report"("takenById");

-- CreateIndex
CREATE UNIQUE INDEX "Report_companyId_sourceKey_key" ON "Report"("companyId", "sourceKey");

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_stopId_fkey" FOREIGN KEY ("stopId") REFERENCES "Stop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_takenById_fkey" FOREIGN KEY ("takenById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Бележката на шофьора е до 500 знака (като в STOP_DELAY); поетият сигнал има и кой, и кога.
ALTER TABLE "Report"
  ADD CONSTRAINT "Report_note_check" CHECK ("note" IS NULL OR char_length("note") <= 500),
  ADD CONSTRAINT "Report_taken_check" CHECK ("takenById" IS NULL OR "takenAt" IS NOT NULL);
