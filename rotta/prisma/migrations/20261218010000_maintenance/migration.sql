-- Сервизът (SPEC инв. 94): записите за камион или ремарке, снимките им, сроковете по километри.

-- CreateEnum
CREATE TYPE "MaintenanceKind" AS ENUM ('TAGLIANDO', 'GOMME', 'FRENI', 'REVISIONE', 'TACHIGRAFO', 'RIPARAZIONE', 'SINISTRO', 'ALTRO');

-- AlterEnum
ALTER TYPE "DeadlineKind" ADD VALUE 'TAGLIANDO';

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "maintenanceId" UUID;

-- AlterTable
ALTER TABLE "Deadline" ADD COLUMN     "dueKm" INTEGER,
ADD COLUMN     "remindedKmStage" INTEGER,
ADD COLUMN     "repeatKm" INTEGER;

-- CreateTable
CREATE TABLE "MaintenanceRecord" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "vehicleId" UUID,
    "trailerId" UUID,
    "reportId" UUID,
    "kind" "MaintenanceKind" NOT NULL,
    "performedOn" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "workshop" TEXT,
    "costCents" INTEGER,
    "odometerKm" INTEGER,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaintenanceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceRecord_reportId_key" ON "MaintenanceRecord"("reportId");

-- CreateIndex
CREATE INDEX "MaintenanceRecord_companyId_performedOn_idx" ON "MaintenanceRecord"("companyId", "performedOn");

-- CreateIndex
CREATE INDEX "MaintenanceRecord_vehicleId_performedOn_idx" ON "MaintenanceRecord"("vehicleId", "performedOn");

-- CreateIndex
CREATE INDEX "MaintenanceRecord_trailerId_performedOn_idx" ON "MaintenanceRecord"("trailerId", "performedOn");

-- CreateIndex
CREATE INDEX "Attachment_maintenanceId_idx" ON "Attachment"("maintenanceId");

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_maintenanceId_fkey" FOREIGN KEY ("maintenanceId") REFERENCES "MaintenanceRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceRecord" ADD CONSTRAINT "MaintenanceRecord_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceRecord" ADD CONSTRAINT "MaintenanceRecord_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceRecord" ADD CONSTRAINT "MaintenanceRecord_trailerId_fkey" FOREIGN KEY ("trailerId") REFERENCES "Trailer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceRecord" ADD CONSTRAINT "MaintenanceRecord_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "Report"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Точно един субект; описанието е задължително; сумите и километрите в границите на API-то.
ALTER TABLE "MaintenanceRecord"
  ADD CONSTRAINT "MaintenanceRecord_subject_check" CHECK (("vehicleId" IS NULL) <> ("trailerId" IS NULL)),
  ADD CONSTRAINT "MaintenanceRecord_description_check" CHECK (char_length("description") BETWEEN 1 AND 500),
  ADD CONSTRAINT "MaintenanceRecord_workshop_check" CHECK ("workshop" IS NULL OR char_length("workshop") <= 120),
  ADD CONSTRAINT "MaintenanceRecord_cost_check" CHECK ("costCents" IS NULL OR "costCents" BETWEEN 0 AND 5000000),
  ADD CONSTRAINT "MaintenanceRecord_km_check" CHECK (
    "odometerKm" IS NULL OR ("vehicleId" IS NOT NULL AND "odometerKm" BETWEEN 0 AND 9999999)
  );

-- Снимката е или на спирка, или на запис за сервиз — не и на двете.
ALTER TABLE "Attachment"
  ADD CONSTRAINT "Attachment_owner_check" CHECK ("maintenanceId" IS NULL OR "stopId" IS NULL);

-- Километрите в сроковете — само за камион.
ALTER TABLE "Deadline"
  ADD CONSTRAINT "Deadline_due_km_check" CHECK (
    "dueKm" IS NULL OR ("vehicleId" IS NOT NULL AND "dueKm" BETWEEN 1 AND 9999999)
  ),
  ADD CONSTRAINT "Deadline_repeat_km_check" CHECK (
    "repeatKm" IS NULL OR ("vehicleId" IS NOT NULL AND "repeatKm" BETWEEN 1 AND 1000000)
  ),
  ADD CONSTRAINT "Deadline_km_stage_check" CHECK ("remindedKmStage" IS NULL OR "remindedKmStage" IN (0, 1000));
