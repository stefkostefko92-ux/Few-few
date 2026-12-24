-- Разпределението на камионите по шофьори с история (SPEC инв. 77).
-- btree_gist е „trusted“ (PostgreSQL 13+): създава го и собственикът на базата.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- CreateTable
CREATE TABLE "VehicleAssignment" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VehicleAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VehicleAssignment_companyId_fromDate_idx" ON "VehicleAssignment"("companyId", "fromDate");

-- CreateIndex
CREATE INDEX "VehicleAssignment_vehicleId_fromDate_idx" ON "VehicleAssignment"("vehicleId", "fromDate");

-- CreateIndex
CREATE INDEX "VehicleAssignment_driverId_fromDate_idx" ON "VehicleAssignment"("driverId", "fromDate");

-- AddForeignKey
ALTER TABLE "VehicleAssignment" ADD CONSTRAINT "VehicleAssignment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleAssignment" ADD CONSTRAINT "VehicleAssignment_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleAssignment" ADD CONSTRAINT "VehicleAssignment_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "VehicleAssignment"
  ADD CONSTRAINT "VehicleAssignment_dates_check" CHECK ("toDate" IS NULL OR "toDate" >= "fromDate"),
  -- Една и съща двойка камион–шофьор не се застъпва по дни (двата края включително, без край = безкрай).
  ADD CONSTRAINT "VehicleAssignment_no_overlap" EXCLUDE USING gist (
    "vehicleId" WITH =,
    "driverId" WITH =,
    daterange("fromDate", "toDate", '[]') WITH &&
  );
