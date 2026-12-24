-- „Rientro in sede“ (SPEC инв. 89): само добавя — нова стойност на вида и колони с NULL или стойност по
-- подразбиране; заварените курсове и спирки не се пипат.
ALTER TYPE "StopKind" ADD VALUE 'RETURN';

ALTER TABLE "Company" ADD COLUMN "depotAddress" TEXT,
ADD COLUMN "depotPostalCode" TEXT,
ADD COLUMN "depotCity" TEXT,
ADD COLUMN "depotProvince" TEXT,
ADD COLUMN "depotCountry" TEXT NOT NULL DEFAULT 'IT',
ADD COLUMN "autoReturn" BOOLEAN NOT NULL DEFAULT false;
