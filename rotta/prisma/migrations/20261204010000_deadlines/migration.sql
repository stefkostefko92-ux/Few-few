-- Сроковете на превозите, ремаркетата и шофьорите (SPEC инв. 68).
-- CreateEnum
CREATE TYPE "DeadlineKind" AS ENUM ('REVISIONE', 'ASSICURAZIONE', 'BOLLO', 'TACHIGRAFO_REVISIONE', 'TACHIGRAFO_SCARICO_VEICOLO', 'ATP', 'ADR_VEICOLO', 'PATENTE', 'CQC', 'CARTA_TACHIGRAFICA', 'TACHIGRAFO_SCARICO_CARTA', 'ADR_AUTISTA', 'VISITA_MEDICA', 'ALTRO');

-- CreateTable
CREATE TABLE "Deadline" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "vehicleId" UUID,
    "trailerId" UUID,
    "driverId" UUID,
    "kind" "DeadlineKind" NOT NULL,
    "label" TEXT,
    "dueOn" DATE NOT NULL,
    "repeatDays" INTEGER,
    "remindedStage" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Deadline_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Deadline_companyId_dueOn_idx" ON "Deadline"("companyId", "dueOn");

-- CreateIndex
CREATE INDEX "Deadline_vehicleId_idx" ON "Deadline"("vehicleId");

-- CreateIndex
CREATE INDEX "Deadline_trailerId_idx" ON "Deadline"("trailerId");

-- CreateIndex
CREATE INDEX "Deadline_driverId_idx" ON "Deadline"("driverId");

-- AddForeignKey
ALTER TABLE "Deadline" ADD CONSTRAINT "Deadline_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deadline" ADD CONSTRAINT "Deadline_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deadline" ADD CONSTRAINT "Deadline_trailerId_fkey" FOREIGN KEY ("trailerId") REFERENCES "Trailer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deadline" ADD CONSTRAINT "Deadline_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Точно един субект; повторението — от 1 ден до 10 години; праговете — 30, 7 или 0 (SPEC инв. 68).
ALTER TABLE "Deadline" ADD CONSTRAINT "Deadline_subject_check"
  CHECK (num_nonnulls("vehicleId", "trailerId", "driverId") = 1);
ALTER TABLE "Deadline" ADD CONSTRAINT "Deadline_repeat_check"
  CHECK ("repeatDays" IS NULL OR "repeatDays" BETWEEN 1 AND 3650);
ALTER TABLE "Deadline" ADD CONSTRAINT "Deadline_stage_check"
  CHECK ("remindedStage" IS NULL OR "remindedStage" IN (30, 7, 0));
