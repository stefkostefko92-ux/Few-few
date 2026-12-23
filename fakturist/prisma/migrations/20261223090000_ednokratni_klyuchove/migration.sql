-- Еднократният ключ на формата за проформа и за плащане: повторена заявка не прави втори запис.
ALTER TABLE "Proforma" ADD COLUMN "submissionToken" TEXT;
ALTER TABLE "DocumentPayment" ADD COLUMN "submissionToken" TEXT;
CREATE UNIQUE INDEX "Proforma_organizationId_submissionToken_key" ON "Proforma"("organizationId", "submissionToken");
CREATE UNIQUE INDEX "DocumentPayment_documentId_submissionToken_key" ON "DocumentPayment"("documentId", "submissionToken");
