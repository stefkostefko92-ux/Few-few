-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "closureRequestedAt" TIMESTAMP(3),
ADD COLUMN     "closureRequestedById" UUID,
ADD COLUMN     "closureScheduledFor" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ComplianceProfile" ADD COLUMN     "samplingJustification" TEXT;

-- CreateTable
CREATE TABLE "ErasureRecord" (
    "id" UUID NOT NULL,
    "companyRef" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL,
    "erasedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stats" JSONB NOT NULL,

    CONSTRAINT "ErasureRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ErasureRecord_companyRef_idx" ON "ErasureRecord"("companyRef");

-- ── Честотата на GPS (SPEC инв. 15): 120–900 s; под 300 s само с писмена обосновка ──────────────────────
-- Съществуващите редове отиват към по-защитната стойност, вместо миграцията да падне.
UPDATE "ComplianceProfile" SET "samplingSeconds" = 300
  WHERE "samplingSeconds" < 120 OR ("samplingSeconds" < 300 AND "samplingJustification" IS NULL);
ALTER TABLE "ComplianceProfile" DROP CONSTRAINT "ComplianceProfile_sampling_range";
ALTER TABLE "ComplianceProfile"
  ADD CONSTRAINT "ComplianceProfile_sampling_range" CHECK ("samplingSeconds" BETWEEN 120 AND 900),
  ADD CONSTRAINT "ComplianceProfile_sampling_justified" CHECK (
    "samplingSeconds" >= 300 OR length(coalesce("samplingJustification", '')) >= 10
  );

-- ── Одитът в края на договора (SPEC инв. 32, чл. 28(3)(g) GDPR) ────────────────────────────────────────
-- Единственото изключение от „само за добавяне“: DELETE на редовете на ТОЧНО тази фирма, в транзакцията на
-- изтриването, която слага `rotta.erase_company` локално (set_config(…, true)). Всичко друго остава забранено.
CREATE OR REPLACE FUNCTION rotta_audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND OLD."companyId" IS NOT NULL
     AND coalesce(current_setting('rotta.erase_company', true), '') = OLD."companyId"::text THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'AuditLog е само за добавяне' USING ERRCODE = 'insufficient_privilege';
END;
$$;
