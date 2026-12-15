-- Позициите от телематиката на камиона (SPEC инв. 109): модулът TELEMATICS, източникът на пробата, уредът на
-- камиона, флагът и клаузата в GPS профила и шифрованият акаунт на фирмата при доставчика.

-- AlterEnum
ALTER TYPE "AppModule" ADD VALUE 'TELEMATICS';

-- AlterEnum
ALTER TYPE "AcceptanceSubject" ADD VALUE 'TELEMATICS';

-- CreateEnum
CREATE TYPE "PositionSource" AS ENUM ('PHONE', 'TELEMATICS');

-- CreateEnum
CREATE TYPE "TelematicsProvider" AS ENUM ('WEBFLEET', 'GEOTAB');

-- AlterTable
ALTER TABLE "PositionSample" ADD COLUMN "source" "PositionSource" NOT NULL DEFAULT 'PHONE';

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN "telematicsUnit" TEXT;

-- AlterTable
ALTER TABLE "ComplianceProfile" ADD COLUMN "telematicsPositions" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "telematicsClause" TEXT;

ALTER TABLE "ComplianceProfile" ADD CONSTRAINT "ComplianceProfile_telematics_check"
  CHECK (NOT "telematicsPositions" OR "telematicsClause" IS NOT NULL);

-- CreateTable
CREATE TABLE "TelematicsAccount" (
    "companyId" UUID NOT NULL,
    "provider" "TelematicsProvider" NOT NULL,
    "secretEnc" TEXT NOT NULL,
    "sessionEnc" TEXT,
    "label" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "setById" UUID,
    "setAt" TIMESTAMP(3) NOT NULL,
    "lastPollAt" TIMESTAMP(3),
    "lastOkAt" TIMESTAMP(3),
    "lastError" TEXT,
    "pausedAt" TIMESTAMP(3),
    "backoffUntil" TIMESTAMP(3),

    CONSTRAINT "TelematicsAccount_pkey" PRIMARY KEY ("companyId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_companyId_telematicsUnit_key" ON "Vehicle"("companyId", "telematicsUnit");

-- AddForeignKey
ALTER TABLE "TelematicsAccount" ADD CONSTRAINT "TelematicsAccount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
