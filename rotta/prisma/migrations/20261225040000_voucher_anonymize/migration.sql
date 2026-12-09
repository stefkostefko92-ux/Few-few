-- Анонимизиран ваучер (SPEC инв. 100; чл. 16–17 GDPR): само затворен, без данните на лицата.
ALTER TABLE "PalletVoucher" ADD COLUMN "anonymizedAt" TIMESTAMP(3);

ALTER TABLE "PalletVoucher" ADD CONSTRAINT "PalletVoucher_anonymized_check" CHECK (
  "anonymizedAt" IS NULL OR (
    "status" <> 'OPEN'
    AND "obligorName" IS NULL AND "obligorTaxId" IS NULL AND "obligorEmail" IS NULL
    AND "beneficiaryName" IS NULL AND "beneficiaryTaxId" IS NULL
    AND "customerId" IS NULL AND "stopId" IS NULL AND "createdById" IS NULL
  )
);
