-- Модулите, които фирмата включва сама с приемане на версията на договора (SPEC инв. 102). Само добавяне.
CREATE TYPE "AppModule" AS ENUM ('PALLET_VOUCHERS');

CREATE TABLE "ModuleConsent" (
    "companyId" UUID NOT NULL,
    "module" "AppModule" NOT NULL,
    "contractVersion" TEXT NOT NULL,
    "enabledAt" TIMESTAMP(3) NOT NULL,
    "enabledById" UUID,

    CONSTRAINT "ModuleConsent_pkey" PRIMARY KEY ("companyId","module")
);

ALTER TABLE "ModuleConsent" ADD CONSTRAINT "ModuleConsent_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ModuleConsent" ADD CONSTRAINT "ModuleConsent_contractVersion_check" CHECK (
  length("contractVersion") BETWEEN 1 AND 20
);
