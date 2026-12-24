-- Километраж: показанието на таблото при старт и край на курса (SPEC инв. 60).
ALTER TABLE "Trip" ADD COLUMN "odometerStartKm" INTEGER;
ALTER TABLE "Trip" ADD COLUMN "odometerEndKm" INTEGER;
ALTER TABLE "Vehicle" ADD COLUMN "odometerKm" INTEGER;
ALTER TABLE "Vehicle" ADD COLUMN "odometerAt" TIMESTAMP(3);
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_odometer_check" CHECK (
  ("odometerStartKm" IS NULL OR "odometerStartKm" BETWEEN 0 AND 9999999)
  AND ("odometerEndKm" IS NULL OR "odometerEndKm" BETWEEN 0 AND 9999999)
  AND ("odometerStartKm" IS NULL OR "odometerEndKm" IS NULL
       OR "odometerEndKm" - "odometerStartKm" BETWEEN 0 AND 2000)
);
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_odometer_check"
  CHECK ("odometerKm" IS NULL OR "odometerKm" BETWEEN 0 AND 9999999);
