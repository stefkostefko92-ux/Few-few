-- Разходите по курс за маржа (SPEC инв. 72).
-- CreateEnum
CREATE TYPE "CostKind" AS ENUM ('FUEL', 'TOLL', 'SUBCONTRACT', 'DRIVER', 'OTHER');

-- CreateTable
CREATE TABLE "TripCost" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "kind" "CostKind" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,

    CONSTRAINT "TripCost_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TripCost_tripId_idx" ON "TripCost"("tripId");

-- CreateIndex
CREATE INDEX "TripCost_companyId_createdAt_idx" ON "TripCost"("companyId", "createdAt");

-- AddForeignKey
ALTER TABLE "TripCost" ADD CONSTRAINT "TripCost_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripCost" ADD CONSTRAINT "TripCost_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "TripCost" ADD CONSTRAINT "TripCost_amount_check" CHECK ("amountCents" BETWEEN 0 AND 5000000);
