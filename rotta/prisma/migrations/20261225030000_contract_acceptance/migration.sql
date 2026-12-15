-- Доказателството за приемането на версия при включване на функция (условия т. 8.3, 9.2; SPEC инв. 102).
-- Без външен ключ към фирмата: остава след изтриването ѝ до "purgeAt" (5 години).
CREATE TYPE "AcceptanceSubject" AS ENUM ('PRESENZE', 'ASSENZE', 'TRASFERTE', 'PALLET_VOUCHERS');

CREATE TABLE "ContractAcceptance" (
    "id" UUID NOT NULL,
    "companyRef" UUID NOT NULL,
    "companyName" TEXT NOT NULL,
    "companyTaxId" TEXT,
    "subject" "AcceptanceSubject" NOT NULL,
    "contractVersion" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL,
    "acceptedByName" TEXT NOT NULL,
    "purgeAt" TIMESTAMP(3),

    CONSTRAINT "ContractAcceptance_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ContractAcceptance_companyRef_acceptedAt_idx" ON "ContractAcceptance"("companyRef", "acceptedAt");
CREATE INDEX "ContractAcceptance_purgeAt_idx" ON "ContractAcceptance"("purgeAt");

ALTER TABLE "ContractAcceptance" ADD CONSTRAINT "ContractAcceptance_check" CHECK (
  length("contractVersion") BETWEEN 1 AND 20
  AND length(btrim("companyName")) BETWEEN 1 AND 300
  AND length("acceptedByName") BETWEEN 1 AND 300
  AND ("companyTaxId" IS NULL OR length("companyTaxId") <= 40)
);
