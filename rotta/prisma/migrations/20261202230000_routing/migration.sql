-- Км и време до спирката (SPEC инв. 59).
ALTER TABLE "Stop" ADD COLUMN "geoSource" TEXT;
ALTER TABLE "Stop" ADD COLUMN "geocodedAt" TIMESTAMP(3);
ALTER TABLE "Stop" ADD COLUMN "legDistanceM" INTEGER;
ALTER TABLE "Stop" ADD COLUMN "legDurationS" INTEGER;
ALTER TABLE "Stop" ADD CONSTRAINT "Stop_geoSource_check"
  CHECK ("geoSource" IS NULL OR "geoSource" IN ('PIN', 'GEOCODER'));
ALTER TABLE "Stop" ADD CONSTRAINT "Stop_leg_check"
  CHECK (("legDistanceM" IS NULL OR "legDistanceM" >= 0) AND ("legDurationS" IS NULL OR "legDurationS" >= 0));
