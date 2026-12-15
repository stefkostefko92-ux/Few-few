-- Бранд на фирмата (SPEC инв. 62): цвят и лого.
ALTER TABLE "Company" ADD COLUMN "brandColor" TEXT;
ALTER TABLE "Company" ADD CONSTRAINT "Company_brandColor_check"
  CHECK ("brandColor" IS NULL OR "brandColor" ~ '^#[0-9A-F]{6}$');

CREATE TABLE "CompanyLogo" (
    "companyId" UUID NOT NULL,
    "data" BYTEA NOT NULL,
    "sha256" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyLogo_pkey" PRIMARY KEY ("companyId")
);

ALTER TABLE "CompanyLogo" ADD CONSTRAINT "CompanyLogo_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
