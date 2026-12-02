-- Данните на превозвача и товарът за товарителницата/CMR (SPEC инв. 70).
ALTER TABLE "Company"
  ADD COLUMN "legalName" TEXT,
  ADD COLUMN "taxCode" TEXT,
  ADD COLUMN "address" TEXT,
  ADD COLUMN "postalCode" TEXT,
  ADD COLUMN "city" TEXT,
  ADD COLUMN "province" TEXT,
  ADD COLUMN "country" TEXT NOT NULL DEFAULT 'IT',
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "email" TEXT,
  ADD COLUMN "pec" TEXT,
  ADD COLUMN "alboNumber" TEXT;

ALTER TABLE "Company"
  ADD CONSTRAINT "Company_country_check" CHECK ("country" ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT "Company_taxCode_check" CHECK ("taxCode" IS NULL OR "taxCode" ~ '^[A-Z0-9]{11,16}$');

ALTER TABLE "Stop"
  ADD COLUMN "consignorAddress" TEXT,
  ADD COLUMN "packaging" TEXT,
  ADD COLUMN "marks" TEXT,
  ADD COLUMN "dangerousGoods" TEXT;
