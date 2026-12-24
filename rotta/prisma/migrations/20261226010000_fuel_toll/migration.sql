-- Карти за гориво и пътни такси, справката за акциза (SPEC инв. 103).
ALTER TYPE "AppModule" ADD VALUE 'FUEL_TOLL';
ALTER TYPE "AcceptanceSubject" ADD VALUE 'FUEL_TOLL';

CREATE TYPE "EuroClass" AS ENUM ('EURO0', 'EURO1', 'EURO2', 'EURO3', 'EURO4', 'EURO5', 'EURO6');
CREATE TYPE "VehicleTxKind" AS ENUM ('FUEL', 'TOLL');
CREATE TYPE "FuelProduct" AS ENUM ('DIESEL', 'HVO', 'ADBLUE', 'PETROL', 'OTHER');

ALTER TABLE "Vehicle" ADD COLUMN "euroClass" "EuroClass";

CREATE TABLE "VehicleTxImport" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "kind" "VehicleTxKind" NOT NULL,
    "rows" INTEGER NOT NULL,
    "duplicates" INTEGER NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VehicleTxImport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VehicleTx" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "importId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "kind" "VehicleTxKind" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "day" DATE NOT NULL,
    "ml" INTEGER,
    "product" "FuelProduct",
    "netCents" INTEGER NOT NULL,
    "vatCents" INTEGER,
    "country" TEXT,
    "station" TEXT,
    "cardLast4" TEXT,
    "docNumber" TEXT,
    "entry" TEXT,
    "exit" TEXT,
    "tollClass" TEXT,
    "fingerprint" TEXT NOT NULL,
    "purgeAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleTx_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExciseRefundRate" (
    "id" UUID NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "centsPer1000L" INTEGER NOT NULL,
    "admProtocol" TEXT NOT NULL,
    "publishedOn" DATE NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExciseRefundRate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "VehicleTxImport_companyId_createdAt_idx" ON "VehicleTxImport"("companyId", "createdAt");
CREATE UNIQUE INDEX "VehicleTx_companyId_fingerprint_key" ON "VehicleTx"("companyId", "fingerprint");
CREATE INDEX "VehicleTx_importId_idx" ON "VehicleTx"("importId");
CREATE INDEX "VehicleTx_vehicleId_day_idx" ON "VehicleTx"("vehicleId", "day");
CREATE INDEX "VehicleTx_companyId_day_idx" ON "VehicleTx"("companyId", "day");
CREATE INDEX "VehicleTx_purgeAt_idx" ON "VehicleTx"("purgeAt");
CREATE INDEX "ExciseRefundRate_fromDate_idx" ON "ExciseRefundRate"("fromDate");

ALTER TABLE "VehicleTxImport" ADD CONSTRAINT "VehicleTxImport_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VehicleTx" ADD CONSTRAINT "VehicleTx_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VehicleTx" ADD CONSTRAINT "VehicleTx_importId_fkey" FOREIGN KEY ("importId") REFERENCES "VehicleTxImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VehicleTx" ADD CONSTRAINT "VehicleTx_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Границите от SPEC: сумите до 50 000 €, литрите 0,001–2000, само 4 цифри от картата, горивото с литри и продукт.
ALTER TABLE "VehicleTxImport" ADD CONSTRAINT "VehicleTxImport_check" CHECK (
  "rows" BETWEEN 1 AND 5000 AND "duplicates" >= 0
);
ALTER TABLE "VehicleTx" ADD CONSTRAINT "VehicleTx_check" CHECK (
  "netCents" BETWEEN 0 AND 5000000
  AND ("vatCents" IS NULL OR "vatCents" BETWEEN 0 AND 5000000)
  AND ("cardLast4" IS NULL OR "cardLast4" ~ '^[0-9]{4}$')
  AND ("country" IS NULL OR "country" ~ '^[A-Z]{2}$')
  AND ("station" IS NULL OR length("station") <= 120)
  AND ("docNumber" IS NULL OR length("docNumber") <= 60)
  AND ("entry" IS NULL OR length("entry") <= 80)
  AND ("exit" IS NULL OR length("exit") <= 80)
  AND ("tollClass" IS NULL OR length("tollClass") <= 10)
  AND length("fingerprint") = 64
  AND (
    ("kind" = 'FUEL' AND "ml" BETWEEN 1 AND 2000000 AND "product" IS NOT NULL
      AND "entry" IS NULL AND "exit" IS NULL AND "tollClass" IS NULL)
    OR ("kind" = 'TOLL' AND "ml" IS NULL AND "product" IS NULL AND "cardLast4" IS NULL)
  )
);

-- Ставките: сумата, адресът буквално https://, периодът; без застъпване (EXCLUDE, както разпределенията).
ALTER TABLE "ExciseRefundRate" ADD CONSTRAINT "ExciseRefundRate_check" CHECK (
  "centsPer1000L" BETWEEN 1 AND 100000
  AND "fromDate" <= "toDate"
  AND length("admProtocol") BETWEEN 1 AND 60
  AND "sourceUrl" LIKE 'https://%' AND length("sourceUrl") <= 500
);
ALTER TABLE "ExciseRefundRate" ADD CONSTRAINT "ExciseRefundRate_no_overlap" EXCLUDE USING gist (
  daterange("fromDate", "toDate", '[]') WITH &&
);
