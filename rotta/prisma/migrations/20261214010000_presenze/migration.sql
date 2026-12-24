-- М27 (SPEC инв. 91): часовете за заплатите — Presenze. Само добавяне: нови таблици, колони и стойност на Role.
-- Плюс заключването на дисциплинарната употреба при CCNL Logistica (чл. 11 septies, ал. 3; решение на
-- собственика от 04.12.2026): без настройки важи Logistica, затова вече включеният флаг се изключва с одит.

-- CreateEnum
CREATE TYPE "Ccnl" AS ENUM ('LOGISTICA_TRASPORTO_MERCI', 'CUSTOM');

-- CreateEnum
CREATE TYPE "Employment" AS ENUM ('EMPLOYEE', 'SELF_EMPLOYED', 'AGENCY');

-- CreateEnum
CREATE TYPE "PunchKind" AS ENUM ('START', 'BREAK_START', 'BREAK_END', 'END');

-- CreateEnum
CREATE TYPE "PunchSource" AS ENUM ('APP', 'OFFICE');

-- CreateEnum
CREATE TYPE "WorkCategory" AS ENUM ('WORK', 'AVAILABLE');

-- CreateEnum
CREATE TYPE "WorkMonthStatus" AS ENUM ('OPEN', 'CLOSED', 'CONFIRMED', 'DISPUTED');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'PAYROLL';

-- AlterTable
ALTER TABLE "Driver" ADD COLUMN     "employment" "Employment" NOT NULL DEFAULT 'EMPLOYEE',
ADD COLUMN     "hoursInfoAt" TIMESTAMP(3),
ADD COLUMN     "hoursInfoVersion" TEXT,
ADD COLUMN     "payrollCode" TEXT;

-- CreateTable
CREATE TABLE "PayrollConfig" (
    "companyId" UUID NOT NULL,
    "ccnl" "Ccnl" NOT NULL DEFAULT 'LOGISTICA_TRASPORTO_MERCI',
    "weeklyNormalMin" INTEGER NOT NULL DEFAULT 2340,
    "nightFromMin" INTEGER NOT NULL DEFAULT 1320,
    "nightToMin" INTEGER NOT NULL DEFAULT 360,
    "patronDay" TEXT,
    "useTacho" BOOLEAN NOT NULL DEFAULT true,
    "useApp" BOOLEAN NOT NULL DEFAULT true,
    "csvSeparator" TEXT NOT NULL DEFAULT ';',
    "decimalComma" BOOLEAN NOT NULL DEFAULT true,
    "codes" JSONB NOT NULL,
    "enabledAt" TIMESTAMP(3),
    "enabledById" UUID,
    "contractVersion" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" UUID,

    CONSTRAINT "PayrollConfig_pkey" PRIMARY KEY ("companyId")
);

-- CreateTable
CREATE TABLE "ShiftPunch" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "kind" "PunchKind" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "source" "PunchSource" NOT NULL,
    "deviceId" UUID,
    "createdById" UUID,
    "reason" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedById" UUID,
    "voidReason" TEXT,
    "purgeAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShiftPunch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkAdjustment" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "category" "WorkCategory" NOT NULL,
    "minutes" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedById" UUID,
    "voidReason" TEXT,
    "purgeAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkMonth" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "status" "WorkMonthStatus" NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 0,
    "closedAt" TIMESTAMP(3),
    "closedById" UUID,
    "confirmedAt" TIMESTAMP(3),
    "confirmedDeviceId" UUID,
    "otherEmployer" BOOLEAN,
    "disputedAt" TIMESTAMP(3),
    "disputeNote" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "reopenedById" UUID,
    "reopenReason" TEXT,
    "purgeAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkMonth_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkMonthClose" (
    "id" UUID NOT NULL,
    "workMonthId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "json" TEXT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL,
    "closedById" UUID NOT NULL,

    CONSTRAINT "WorkMonthClose_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ShiftPunch_companyId_driverId_at_idx" ON "ShiftPunch"("companyId", "driverId", "at");

-- CreateIndex
CREATE INDEX "ShiftPunch_driverId_at_idx" ON "ShiftPunch"("driverId", "at");

-- CreateIndex
CREATE INDEX "ShiftPunch_purgeAt_idx" ON "ShiftPunch"("purgeAt");

-- CreateIndex
CREATE INDEX "WorkAdjustment_companyId_driverId_date_idx" ON "WorkAdjustment"("companyId", "driverId", "date");

-- CreateIndex
CREATE INDEX "WorkAdjustment_purgeAt_idx" ON "WorkAdjustment"("purgeAt");

-- CreateIndex
CREATE INDEX "WorkMonth_companyId_month_idx" ON "WorkMonth"("companyId", "month");

-- CreateIndex
CREATE INDEX "WorkMonth_purgeAt_idx" ON "WorkMonth"("purgeAt");

-- CreateIndex
CREATE UNIQUE INDEX "WorkMonth_driverId_month_key" ON "WorkMonth"("driverId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "WorkMonthClose_workMonthId_version_key" ON "WorkMonthClose"("workMonthId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "Driver_companyId_payrollCode_key" ON "Driver"("companyId", "payrollCode");

-- AddForeignKey
ALTER TABLE "PayrollConfig" ADD CONSTRAINT "PayrollConfig_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftPunch" ADD CONSTRAINT "ShiftPunch_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftPunch" ADD CONSTRAINT "ShiftPunch_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkAdjustment" ADD CONSTRAINT "WorkAdjustment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkAdjustment" ADD CONSTRAINT "WorkAdjustment_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkMonth" ADD CONSTRAINT "WorkMonth_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkMonth" ADD CONSTRAINT "WorkMonth_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkMonthClose" ADD CONSTRAINT "WorkMonthClose_workMonthId_fkey" FOREIGN KEY ("workMonthId") REFERENCES "WorkMonth"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Границите (и в zod): 600–3600 мин седмично, минути от денонощието, поне един източник, формат на CSV.
ALTER TABLE "PayrollConfig"
  ADD CONSTRAINT "PayrollConfig_weekly_check" CHECK ("weeklyNormalMin" BETWEEN 600 AND 3600),
  ADD CONSTRAINT "PayrollConfig_night_check" CHECK ("nightFromMin" BETWEEN 0 AND 1439 AND "nightToMin" BETWEEN 0 AND 1439),
  ADD CONSTRAINT "PayrollConfig_source_check" CHECK ("useTacho" OR "useApp"),
  ADD CONSTRAINT "PayrollConfig_csv_check" CHECK ("csvSeparator" IN (';', ',') AND NOT ("csvSeparator" = ',' AND "decimalComma")),
  ADD CONSTRAINT "PayrollConfig_patron_check" CHECK ("patronDay" IS NULL OR "patronDay" ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  ADD CONSTRAINT "PayrollConfig_enabled_check" CHECK (("enabledAt" IS NULL) = ("contractVersion" IS NULL));

-- Отметката от телефона носи устройството; от офиса — автора и причината. Анулирането — всичко заедно.
ALTER TABLE "ShiftPunch"
  ADD CONSTRAINT "ShiftPunch_source_check" CHECK (
    ("source" = 'APP' AND "deviceId" IS NOT NULL) OR
    ("source" = 'OFFICE' AND "createdById" IS NOT NULL AND "reason" IS NOT NULL)
  ),
  ADD CONSTRAINT "ShiftPunch_void_check" CHECK (
    ("voidedAt" IS NULL) = ("voidedById" IS NULL) AND ("voidedAt" IS NULL) = ("voidReason" IS NULL)
  );

ALTER TABLE "WorkAdjustment"
  ADD CONSTRAINT "WorkAdjustment_minutes_check" CHECK ("minutes" BETWEEN -1440 AND 1440 AND "minutes" <> 0),
  ADD CONSTRAINT "WorkAdjustment_void_check" CHECK (
    ("voidedAt" IS NULL) = ("voidedById" IS NULL) AND ("voidedAt" IS NULL) = ("voidReason" IS NULL)
  );

ALTER TABLE "WorkMonth"
  ADD CONSTRAINT "WorkMonth_month_check" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  ADD CONSTRAINT "WorkMonth_version_check" CHECK ("version" >= 0);

-- Отметката и поправката не се променят: позволено е само еднократното анулиране.
CREATE FUNCTION "worktime_void_only"() RETURNS trigger AS $$
BEGIN
  IF OLD."voidedAt" IS NOT NULL
     OR (to_jsonb(NEW) - 'voidedAt' - 'voidedById' - 'voidReason') <> (to_jsonb(OLD) - 'voidedAt' - 'voidedById' - 'voidReason') THEN
    RAISE EXCEPTION '% % is append-only', TG_TABLE_NAME, OLD."id" USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ShiftPunch_void_only" BEFORE UPDATE ON "ShiftPunch"
  FOR EACH ROW EXECUTE FUNCTION "worktime_void_only"();
CREATE TRIGGER "WorkAdjustment_void_only" BEFORE UPDATE ON "WorkAdjustment"
  FOR EACH ROW EXECUTE FUNCTION "worktime_void_only"();

-- Снимката на затворения месец не се променя никога (трие се само със срока, каскадно с месеца).
CREATE FUNCTION "work_month_close_frozen"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'WorkMonthClose % is immutable', OLD."id" USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "WorkMonthClose_frozen" BEFORE UPDATE ON "WorkMonthClose"
  FOR EACH ROW EXECUTE FUNCTION "work_month_close_frozen"();

-- CCNL Logistica (по подразбиране): дисциплинарната употреба се изключва, одитът пази предишното състояние.
INSERT INTO "AuditLog" ("companyId", "action", "entity", "entityId", "meta", "at")
SELECT "companyId", 'compliance.ccnl_lock', 'ComplianceProfile', "companyId"::text,
       jsonb_build_object('ccnl', 'LOGISTICA_TRASPORTO_MERCI', 'by', 'migration',
                          'disciplinarySince', "disciplinarySince"),
       CURRENT_TIMESTAMP
FROM "ComplianceProfile"
WHERE "disciplinaryUse";

UPDATE "ComplianceProfile" SET "disciplinaryUse" = false, "disciplinarySince" = NULL WHERE "disciplinaryUse";
