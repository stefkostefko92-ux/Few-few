-- ETA от приетите позиции и пристигането в зоната (SPEC инв. 107): модулът GPS_ETA, флаговете в GPS профила и
-- изведеното по спирка в отделна таблица (без тригер за уебхуците — те не носят ETA от позициите).

-- AlterEnum
ALTER TYPE "AppModule" ADD VALUE 'GPS_ETA';

-- AlterEnum
ALTER TYPE "AcceptanceSubject" ADD VALUE 'GPS_ETA';

-- AlterTable
ALTER TABLE "ComplianceProfile" ADD COLUMN "etaFromPositions" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "arrivalDetection" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "arrivalRadiusM" INTEGER NOT NULL DEFAULT 300,
ADD COLUMN "positionUseClause" TEXT;

ALTER TABLE "ComplianceProfile" ADD CONSTRAINT "ComplianceProfile_arrivalRadiusM_check"
  CHECK ("arrivalRadiusM" BETWEEN 100 AND 1000);
ALTER TABLE "ComplianceProfile" ADD CONSTRAINT "ComplianceProfile_positionUse_check"
  CHECK ((NOT "etaFromPositions" AND NOT "arrivalDetection") OR "positionUseClause" IS NOT NULL);

-- CreateTable
CREATE TABLE "StopGps" (
    "stopId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "etaAt" TIMESTAMP(3),
    "etaBasisAt" TIMESTAMP(3),
    "nearAt" TIMESTAMP(3),
    "purgeAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StopGps_pkey" PRIMARY KEY ("stopId")
);

-- CreateIndex
CREATE INDEX "StopGps_companyId_idx" ON "StopGps"("companyId");

-- CreateIndex
CREATE INDEX "StopGps_tripId_idx" ON "StopGps"("tripId");

-- CreateIndex
CREATE INDEX "StopGps_purgeAt_idx" ON "StopGps"("purgeAt");

-- AddForeignKey
ALTER TABLE "StopGps" ADD CONSTRAINT "StopGps_stopId_fkey" FOREIGN KEY ("stopId") REFERENCES "Stop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StopGps" ADD CONSTRAINT "StopGps_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StopGps" ADD CONSTRAINT "StopGps_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
