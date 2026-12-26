-- М30 (SPEC инв. 90): делът на горивото във фактурата — DL 193/2026, чл. 2; чл. 83-bis, ал. 5-bis DL 112/2008.
-- Само добавяне: нови таблици и колони, които могат да са празни.

-- CreateEnum
CREATE TYPE "FuelClass" AS ENUM ('A', 'B', 'C', 'D');

-- CreateEnum
CREATE TYPE "FuelStatus" AS ENUM ('NOT_REQUIRED', 'OK', 'CONTRACT_UNKNOWN', 'CLASS_UNKNOWN', 'MIT_MISSING');

-- AlterTable
ALTER TABLE "InvoiceLine" ADD COLUMN     "fuelBp" INTEGER,
ADD COLUMN     "fuelClass" "FuelClass",
ADD COLUMN     "fuelPeriod" TEXT,
ADD COLUMN     "fuelQuotaCents" INTEGER,
ADD COLUMN     "fuelStatus" "FuelStatus";

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "massKg" INTEGER;

-- CreateTable
CREATE TABLE "TransportContract" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "validFrom" DATE NOT NULL,
    "written" BOOLEAN NOT NULL,
    "elements" TEXT[],
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,

    CONSTRAINT "TransportContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FuelIncidence" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "quarter" INTEGER NOT NULL,
    "fuelClass" "FuelClass" NOT NULL,
    "minBp" INTEGER NOT NULL,
    "maxBp" INTEGER NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "publishedOn" DATE NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" UUID,

    CONSTRAINT "FuelIncidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TransportContract_companyId_idx" ON "TransportContract"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "TransportContract_customerId_validFrom_key" ON "TransportContract"("customerId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "FuelIncidence_year_quarter_fuelClass_key" ON "FuelIncidence"("year", "quarter", "fuelClass");

-- AddForeignKey
ALTER TABLE "TransportContract" ADD CONSTRAINT "TransportContract_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportContract" ADD CONSTRAINT "TransportContract_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Масата на камиона: цяло число kg, 500–60 000.
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_massKg_check" CHECK ("massKg" IS NULL OR "massKg" BETWEEN 500 AND 60000);

-- Буквите от чл. 6, ал. 3 D.Lgs. 286/2005 — само познатите.
ALTER TABLE "TransportContract" ADD CONSTRAINT "TransportContract_elements_check"
  CHECK ("elements" <@ ARRAY['a', 'b', 'c', 'c-bis', 'd', 'e', 'e-bis']::TEXT[]);

-- Стойностите на MIT: тримесечие 1–4, 0 ≤ min ≤ max ≤ 10 000 базисни точки, https източник.
ALTER TABLE "FuelIncidence" ADD CONSTRAINT "FuelIncidence_values_check"
  CHECK ("quarter" BETWEEN 1 AND 4 AND "minBp" >= 0 AND "minBp" <= "maxBp" AND "maxBp" <= 10000
         AND "sourceUrl" LIKE 'https://%');

-- Делът на реда: сметнат → всички полета; иначе без процент и сума.
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_fuel_check"
  CHECK (("fuelStatus" = 'OK' AND "fuelClass" IS NOT NULL AND "fuelBp" IS NOT NULL AND "fuelPeriod" IS NOT NULL
          AND "fuelQuotaCents" IS NOT NULL)
         OR (("fuelStatus" IS NULL OR "fuelStatus" <> 'OK') AND "fuelBp" IS NULL AND "fuelQuotaCents" IS NULL));

-- Редът на издадената фактура пази и полетата за горивото (SPEC инв. 71, 90).
CREATE OR REPLACE FUNCTION rotta_invoice_line_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Invoice" i WHERE i."id" = OLD."invoiceId" AND i."status" = 'ISSUED')
     AND EXISTS (SELECT 1 FROM "Company" WHERE "id" = OLD."companyId") THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'lines of issued invoice % are immutable', OLD."invoiceId" USING ERRCODE = 'P0001';
    END IF;
    IF (NEW."invoiceId", NEW."seq", NEW."description", NEW."quantity", NEW."unitPriceCents", NEW."regime",
        NEW."vatRate", NEW."natura", NEW."legalRef", NEW."fuelClass", NEW."fuelStatus", NEW."fuelBp",
        NEW."fuelPeriod", NEW."fuelQuotaCents")
       IS DISTINCT FROM
       (OLD."invoiceId", OLD."seq", OLD."description", OLD."quantity", OLD."unitPriceCents", OLD."regime",
        OLD."vatRate", OLD."natura", OLD."legalRef", OLD."fuelClass", OLD."fuelStatus", OLD."fuelBp",
        OLD."fuelPeriod", OLD."fuelQuotaCents") THEN
      RAISE EXCEPTION 'lines of issued invoice % are immutable', OLD."invoiceId" USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."invoiceId" IS DISTINCT FROM OLD."invoiceId"
     AND EXISTS (SELECT 1 FROM "Invoice" i WHERE i."id" = NEW."invoiceId" AND i."status" = 'ISSUED') THEN
    RAISE EXCEPTION 'lines of issued invoice % are immutable', NEW."invoiceId" USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
