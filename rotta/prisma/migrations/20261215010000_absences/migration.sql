-- Отсъствията (SPEC инв. 92): отделно включване, работните дни, записът с шифрован вид и протокол.

-- CreateEnum
CREATE TYPE "AbsenceStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AbsenceOrigin" AS ENUM ('DRIVER', 'OFFICE');

-- AlterTable
ALTER TABLE "PayrollConfig" ADD COLUMN     "absencesContractVersion" TEXT,
ADD COLUMN     "absencesEnabledAt" TIMESTAMP(3),
ADD COLUMN     "absencesEnabledById" UUID,
ADD COLUMN     "workDaysPerWeek" INTEGER NOT NULL DEFAULT 5;

-- CreateTable
CREATE TABLE "Absence" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "kindEnc" TEXT NOT NULL,
    "protocolEnc" TEXT,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "minutes" INTEGER,
    "status" "AbsenceStatus" NOT NULL,
    "origin" "AbsenceOrigin" NOT NULL,
    "deviceId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "cancelledDeviceId" UUID,
    "purgeAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Absence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Absence_companyId_fromDate_idx" ON "Absence"("companyId", "fromDate");

-- CreateIndex
CREATE INDEX "Absence_driverId_fromDate_idx" ON "Absence"("driverId", "fromDate");

-- CreateIndex
CREATE INDEX "Absence_purgeAt_idx" ON "Absence"("purgeAt");

-- AddForeignKey
ALTER TABLE "Absence" ADD CONSTRAINT "Absence_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Absence" ADD CONSTRAINT "Absence_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Работните дни: 5 или 6. Отсъствията — само при включен Presenze и с приетата версия на договора.
ALTER TABLE "PayrollConfig"
  ADD CONSTRAINT "PayrollConfig_workdays_check" CHECK ("workDaysPerWeek" IN (5, 6)),
  ADD CONSTRAINT "PayrollConfig_absences_check" CHECK (
    ("absencesEnabledAt" IS NULL) = ("absencesContractVersion" IS NULL) AND
    ("absencesEnabledAt" IS NULL OR "enabledAt" IS NOT NULL)
  );

-- Периодът до 366 дни; част от ден — само при един ден (видът се проверява в приложението, той е шифрован).
-- От телефона — устройството; от офиса — авторът. Решението и отмяната — всичко заедно, по състоянието.
ALTER TABLE "Absence"
  ADD CONSTRAINT "Absence_range_check" CHECK ("fromDate" <= "toDate" AND "toDate" - "fromDate" < 366),
  ADD CONSTRAINT "Absence_minutes_check" CHECK (
    "minutes" IS NULL OR ("minutes" BETWEEN 15 AND 600 AND "fromDate" = "toDate")
  ),
  ADD CONSTRAINT "Absence_origin_check" CHECK (
    ("origin" = 'DRIVER' AND "deviceId" IS NOT NULL) OR ("origin" = 'OFFICE' AND "createdById" IS NOT NULL)
  ),
  ADD CONSTRAINT "Absence_decided_check" CHECK (
    ("decidedAt" IS NULL) = ("decidedById" IS NULL) AND ("status" <> 'REJECTED' OR "decidedAt" IS NOT NULL)
  ),
  ADD CONSTRAINT "Absence_cancel_check" CHECK (
    ("status" = 'CANCELLED') = ("cancelledAt" IS NOT NULL) AND
    ("cancelledAt" IS NULL) = ("cancelledById" IS NULL AND "cancelledDeviceId" IS NULL)
  );

-- Само смяната на състоянието по реда: REQUESTED → APPROVED, REJECTED, CANCELLED; APPROVED → CANCELLED.
-- Датите, видът, протоколът и авторът не се пипат; решението се пише веднъж.
CREATE FUNCTION "absence_transition_only"() RETURNS trigger AS $$
DECLARE
  moving CONSTANT text[] := ARRAY['status', 'decidedAt', 'decidedById', 'cancelledAt', 'cancelledById', 'cancelledDeviceId'];
BEGIN
  IF (to_jsonb(NEW) - moving) <> (to_jsonb(OLD) - moving)
     OR NOT (
       (OLD."status" = 'REQUESTED' AND NEW."status" IN ('APPROVED', 'REJECTED', 'CANCELLED')) OR
       (OLD."status" = 'APPROVED' AND NEW."status" = 'CANCELLED')
     )
     OR (OLD."decidedAt" IS NOT NULL AND
         (NEW."decidedAt" IS DISTINCT FROM OLD."decidedAt" OR NEW."decidedById" IS DISTINCT FROM OLD."decidedById"))
  THEN
    RAISE EXCEPTION 'Absence % allows only status transitions', OLD."id" USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Absence_transition_only" BEFORE UPDATE ON "Absence"
  FOR EACH ROW EXECUTE FUNCTION "absence_transition_only"();
