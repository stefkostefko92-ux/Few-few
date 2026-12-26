-- Палетите за размяна и ваучерите (SPEC инв. 100, чл. 17-bis и 17-ter DL 21/2022) и проверките на превозвача
-- по ADR 1.4.2.2.1 (SPEC инв. 101). Само добавяне; ограниченията са накрая.

-- CreateEnum
CREATE TYPE "PalletType" AS ENUM ('EPAL', 'EUR_UIC', 'OTHER');

-- CreateEnum
CREATE TYPE "PalletTerms" AS ENUM ('EXCHANGE', 'SOLD', 'FREE');

-- CreateEnum
CREATE TYPE "VoucherDirection" AS ENUM ('ISSUED', 'RECEIVED');

-- CreateEnum
CREATE TYPE "VoucherStatus" AS ENUM ('OPEN', 'RETURNED', 'PAID', 'CANCELLED');

-- AlterTable
ALTER TABLE "CommessaStop" ADD COLUMN     "palletCount" INTEGER,
ADD COLUMN     "palletQuality" TEXT,
ADD COLUMN     "palletTerms" "PalletTerms",
ADD COLUMN     "palletType" "PalletType",
ADD COLUMN     "palletTypeName" TEXT;

-- AlterTable
ALTER TABLE "Stop" ADD COLUMN     "palletCount" INTEGER,
ADD COLUMN     "palletQuality" TEXT,
ADD COLUMN     "palletTerms" "PalletTerms",
ADD COLUMN     "palletType" "PalletType",
ADD COLUMN     "palletTypeName" TEXT,
ADD COLUMN     "palletsReturned" INTEGER;

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "adrCheckedAt" TIMESTAMP(3),
ADD COLUMN     "adrCheckedById" UUID,
ADD COLUMN     "adrDocument" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "adrEquipment" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "adrInstructions" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "PalletVoucher" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "direction" "VoucherDirection" NOT NULL,
    "number" TEXT,
    "year" INTEGER,
    "seq" INTEGER,
    "issuedOn" DATE NOT NULL,
    "obligorName" TEXT,
    "obligorTaxId" TEXT,
    "obligorEmail" TEXT,
    "beneficiaryName" TEXT,
    "beneficiaryTaxId" TEXT,
    "palletType" "PalletType" NOT NULL,
    "palletTypeName" TEXT,
    "quantity" INTEGER NOT NULL,
    "quality" TEXT,
    "customerId" UUID,
    "stopId" UUID,
    "dueOn" DATE NOT NULL,
    "status" "VoucherStatus" NOT NULL DEFAULT 'OPEN',
    "returnedQty" INTEGER NOT NULL DEFAULT 0,
    "recoveryRequestedOn" DATE,
    "paidCents" INTEGER,
    "paidOn" DATE,
    "cancelReason" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PalletVoucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PalletVoucherCounter" (
    "companyId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PalletVoucherCounter_pkey" PRIMARY KEY ("companyId","year")
);

-- CreateTable
CREATE TABLE "PalletValue" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "palletType" "PalletType" NOT NULL,
    "valueCents" INTEGER NOT NULL,
    "publishedOn" DATE NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PalletValue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PalletVoucher_companyId_status_dueOn_idx" ON "PalletVoucher"("companyId", "status", "dueOn");

-- CreateIndex
CREATE INDEX "PalletVoucher_customerId_idx" ON "PalletVoucher"("customerId");

-- CreateIndex
CREATE INDEX "PalletVoucher_stopId_idx" ON "PalletVoucher"("stopId");

-- CreateIndex
CREATE UNIQUE INDEX "PalletVoucher_companyId_year_seq_key" ON "PalletVoucher"("companyId", "year", "seq");

-- CreateIndex
CREATE INDEX "PalletValue_companyId_palletType_publishedOn_idx" ON "PalletValue"("companyId", "palletType", "publishedOn");

-- AddForeignKey
ALTER TABLE "PalletVoucher" ADD CONSTRAINT "PalletVoucher_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PalletVoucher" ADD CONSTRAINT "PalletVoucher_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PalletVoucher" ADD CONSTRAINT "PalletVoucher_stopId_fkey" FOREIGN KEY ("stopId") REFERENCES "Stop"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PalletVoucherCounter" ADD CONSTRAINT "PalletVoucherCounter_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PalletValue" ADD CONSTRAINT "PalletValue_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Видът и броят са заедно; OTHER иска име, другите — не; условието и класът — само с вид; върнатите ≤ броя.
ALTER TABLE "Stop" ADD CONSTRAINT "Stop_pallets_check" CHECK (
  ("palletType" IS NULL) = ("palletCount" IS NULL)
  AND ("palletCount" IS NULL OR "palletCount" BETWEEN 1 AND 10000)
  AND (("palletType" = 'OTHER') = ("palletTypeName" IS NOT NULL) OR "palletType" IS NULL AND "palletTypeName" IS NULL)
  AND ("palletTypeName" IS NULL OR length(btrim("palletTypeName")) > 0)
  AND ("palletTerms" IS NULL OR "palletType" IS NOT NULL)
  AND ("palletQuality" IS NULL OR "palletType" IS NOT NULL)
  AND ("palletsReturned" IS NULL OR "palletsReturned" BETWEEN 0 AND "palletCount")
);
ALTER TABLE "CommessaStop" ADD CONSTRAINT "CommessaStop_pallets_check" CHECK (
  ("palletType" IS NULL) = ("palletCount" IS NULL)
  AND ("palletCount" IS NULL OR "palletCount" BETWEEN 1 AND 10000)
  AND (("palletType" = 'OTHER') = ("palletTypeName" IS NOT NULL) OR "palletType" IS NULL AND "palletTypeName" IS NULL)
  AND ("palletTypeName" IS NULL OR length(btrim("palletTypeName")) > 0)
  AND ("palletTerms" IS NULL OR "palletType" IS NOT NULL)
  AND ("palletQuality" IS NULL OR "palletType" IS NOT NULL)
);

-- Издаденият има номер от брояча; броят 1–10 000; върнатите ≤ броя; платеното — цели центове до 1 000 000 € с дата;
-- анулираният — с причина; OTHER — с име.
ALTER TABLE "PalletVoucher" ADD CONSTRAINT "PalletVoucher_check" CHECK (
  ("direction" = 'ISSUED') = ("seq" IS NOT NULL AND "year" IS NOT NULL AND "number" IS NOT NULL)
  AND ("seq" IS NULL) = ("year" IS NULL)
  AND "quantity" BETWEEN 1 AND 10000
  AND "returnedQty" BETWEEN 0 AND "quantity"
  AND ("paidCents" IS NULL OR "paidCents" BETWEEN 0 AND 100000000)
  AND ("status" <> 'PAID' OR ("paidCents" IS NOT NULL AND "paidOn" IS NOT NULL))
  AND ("status" <> 'CANCELLED' OR "cancelReason" IS NOT NULL)
  AND ("status" <> 'RETURNED' OR "returnedQty" = "quantity")
  AND (("palletType" = 'OTHER') = ("palletTypeName" IS NOT NULL))
  AND ("palletTypeName" IS NULL OR length(btrim("palletTypeName")) > 0)
);

ALTER TABLE "PalletValue" ADD CONSTRAINT "PalletValue_check" CHECK (
  "valueCents" BETWEEN 1 AND 100000 AND "palletType" IN ('EPAL', 'EUR_UIC')
);
