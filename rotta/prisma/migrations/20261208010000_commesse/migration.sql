-- Commesse — поръчките на клиентите (SPEC инв. 84): само нови таблици и една колона с NULL.
-- CreateEnum
CREATE TYPE "CommessaStatus" AS ENUM ('OPEN', 'CANCELLED');

-- AlterTable
ALTER TABLE "Stop" ADD COLUMN     "commessaId" UUID;

-- CreateTable
CREATE TABLE "Commessa" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "reference" TEXT,
    "loadDate" DATE NOT NULL,
    "deliveryDate" DATE,
    "priceCents" INTEGER,
    "notes" TEXT,
    "status" "CommessaStatus" NOT NULL DEFAULT 'OPEN',
    "tripId" UUID,
    "createdById" UUID,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Commessa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommessaStop" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "commessaId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" "StopKind" NOT NULL,
    "customerId" UUID,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "city" TEXT,
    "postalCode" TEXT,
    "province" TEXT,
    "country" TEXT NOT NULL DEFAULT 'IT',
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "windowFrom" TIMESTAMP(3),
    "windowTo" TIMESTAMP(3),
    "requiredAt" TIMESTAMP(3),
    "notes" TEXT,
    "consignorName" TEXT,
    "consigneeName" TEXT,
    "goodsDescription" TEXT,
    "packageCount" INTEGER,
    "grossWeightGrams" INTEGER,
    "consignorAddress" TEXT,
    "packaging" TEXT,
    "marks" TEXT,
    "dangerousGoods" TEXT,
    "expectedCents" INTEGER,

    CONSTRAINT "CommessaStop_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommessaCounter" (
    "companyId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CommessaCounter_pkey" PRIMARY KEY ("companyId","year")
);

-- CreateIndex
CREATE INDEX "Commessa_companyId_status_loadDate_idx" ON "Commessa"("companyId", "status", "loadDate");

-- CreateIndex
CREATE INDEX "Commessa_tripId_idx" ON "Commessa"("tripId");

-- CreateIndex
CREATE INDEX "Commessa_customerId_idx" ON "Commessa"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Commessa_companyId_year_number_key" ON "Commessa"("companyId", "year", "number");

-- CreateIndex
CREATE INDEX "CommessaStop_commessaId_seq_idx" ON "CommessaStop"("commessaId", "seq");

-- CreateIndex
CREATE INDEX "CommessaStop_companyId_idx" ON "CommessaStop"("companyId");

-- CreateIndex
CREATE INDEX "CommessaStop_customerId_idx" ON "CommessaStop"("customerId");

-- CreateIndex
CREATE INDEX "Stop_commessaId_idx" ON "Stop"("commessaId");

-- AddForeignKey
ALTER TABLE "Stop" ADD CONSTRAINT "Stop_commessaId_fkey" FOREIGN KEY ("commessaId") REFERENCES "Commessa"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commessa" ADD CONSTRAINT "Commessa_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commessa" ADD CONSTRAINT "Commessa_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commessa" ADD CONSTRAINT "Commessa_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommessaStop" ADD CONSTRAINT "CommessaStop_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommessaStop" ADD CONSTRAINT "CommessaStop_commessaId_fkey" FOREIGN KEY ("commessaId") REFERENCES "Commessa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommessaStop" ADD CONSTRAINT "CommessaStop_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommessaCounter" ADD CONSTRAINT "CommessaCounter_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Сумите — цели евроцентове до 50 000 € (както при курса); денят на доставка не е преди товаренето.
ALTER TABLE "Commessa"
  ADD CONSTRAINT "Commessa_priceCents_check" CHECK ("priceCents" IS NULL OR "priceCents" BETWEEN 0 AND 5000000),
  ADD CONSTRAINT "Commessa_dates_check" CHECK ("deliveryDate" IS NULL OR "deliveryDate" >= "loadDate"),
  ADD CONSTRAINT "Commessa_number_check" CHECK ("number" >= 1 AND "year" BETWEEN 2000 AND 2999);
ALTER TABLE "CommessaStop"
  ADD CONSTRAINT "CommessaStop_expected_cents_range" CHECK ("expectedCents" IS NULL OR "expectedCents" BETWEEN 0 AND 5000000);
