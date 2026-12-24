-- Пътят на курса (SPEC инв. 83): цел при всяко четене, пътят изключен по подразбиране, реконструкцията само с него.
CREATE TYPE "AccessPurpose" AS ENUM ('OPERATIONS', 'SAFETY', 'ASSET', 'CUSTOMER_CLAIM');

ALTER TABLE "ComplianceProfile"
  ADD COLUMN "accessPurposes" "AccessPurpose"[] NOT NULL DEFAULT ARRAY[]::"AccessPurpose"[],
  ADD COLUMN "routeView" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "routeClause" TEXT,
  ADD COLUMN "routeReconstruction" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "disciplinaryUse" BOOLEAN NOT NULL DEFAULT false,
  -- Нов профил — никой не вижда позиции на живо (privacy by default, инв. 18). Заварените не се пипат.
  ALTER COLUMN "liveViewRoles" SET DEFAULT ARRAY[]::"Role"[];

ALTER TABLE "ComplianceProfile"
  ADD CONSTRAINT "ComplianceProfile_reconstruction_needs_route" CHECK (NOT "routeReconstruction" OR "routeView"),
  ADD CONSTRAINT "ComplianceProfile_route_needs_clause" CHECK (
    NOT "routeView" OR (char_length(btrim("routeClause")) BETWEEN 1 AND 120 AND cardinality("accessPurposes") > 0)
  );
