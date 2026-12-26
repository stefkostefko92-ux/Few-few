-- Командировките (SPEC инв. 93): отделно включване, ставките на фирмата, флагът трасфертист, поправките на офиса.

-- AlterTable
ALTER TABLE "Driver" ADD COLUMN     "trasfertista" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PayrollConfig" ADD COLUMN     "trasfertaRates" JSONB,
ADD COLUMN     "trasferteContractVersion" TEXT,
ADD COLUMN     "trasferteEnabledAt" TIMESTAMP(3),
ADD COLUMN     "trasferteEnabledById" UUID;

-- CreateTable
CREATE TABLE "TrasfertaCorrection" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "awayMin" INTEGER,
    "abroadMin" INTEGER,
    "overnight" BOOLEAN,
    "excluded" BOOLEAN NOT NULL DEFAULT false,
    "mealProvided" BOOLEAN NOT NULL DEFAULT false,
    "lodgingProvided" BOOLEAN NOT NULL DEFAULT false,
    "mealAtBase" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedById" UUID,
    "voidReason" TEXT,
    "purgeAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrasfertaCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TrasfertaCorrection_companyId_driverId_date_idx" ON "TrasfertaCorrection"("companyId", "driverId", "date");

-- CreateIndex
CREATE INDEX "TrasfertaCorrection_purgeAt_idx" ON "TrasfertaCorrection"("purgeAt");

-- AddForeignKey
ALTER TABLE "TrasfertaCorrection" ADD CONSTRAINT "TrasfertaCorrection_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrasfertaCorrection" ADD CONSTRAINT "TrasfertaCorrection_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Командировките — само при включен Presenze и с приетата версия на договора. 1500 мин — денят от 25 ч при смяната на часа.
ALTER TABLE "PayrollConfig"
  ADD CONSTRAINT "PayrollConfig_trasferte_check" CHECK (
    ("trasferteEnabledAt" IS NULL) = ("trasferteContractVersion" IS NULL) AND
    ("trasferteEnabledAt" IS NULL OR "enabledAt" IS NOT NULL)
  ),
  ADD CONSTRAINT "PayrollConfig_trasfertaRates_check" CHECK (
    "trasfertaRates" IS NULL OR jsonb_typeof("trasfertaRates") = 'object'
  );

ALTER TABLE "TrasfertaCorrection"
  ADD CONSTRAINT "TrasfertaCorrection_away_check" CHECK ("awayMin" IS NULL OR "awayMin" BETWEEN 0 AND 1500),
  ADD CONSTRAINT "TrasfertaCorrection_abroad_check" CHECK (
    "abroadMin" IS NULL OR "abroadMin" BETWEEN 0 AND COALESCE("awayMin", 1500)
  ),
  ADD CONSTRAINT "TrasfertaCorrection_reason_check" CHECK (char_length("reason") BETWEEN 1 AND 500),
  ADD CONSTRAINT "TrasfertaCorrection_void_check" CHECK (
    ("voidedAt" IS NULL) = ("voidedById" IS NULL) AND ("voidedAt" IS NULL) = ("voidReason" IS NULL)
  );

-- Поправката не се променя: позволено е само еднократното анулиране.
CREATE TRIGGER "TrasfertaCorrection_void_only" BEFORE UPDATE ON "TrasfertaCorrection"
  FOR EACH ROW EXECUTE FUNCTION "worktime_void_only"();
