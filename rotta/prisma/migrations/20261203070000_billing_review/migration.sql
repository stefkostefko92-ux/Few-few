-- Прегледите на П5 (SPEC инв. 66): webhook без спорове в Sandbox, подредба на сверката, лимитът по периода,
-- приетите условия.
ALTER TABLE "PaymentConfig" ADD COLUMN "webhookDisputes" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "termsVersion" TEXT,
ADD COLUMN "termsUrl" TEXT,
ADD COLUMN "dpaUrl" TEXT;

ALTER TABLE "Payment" ADD COLUMN "checkedAt" TIMESTAMP(3),
ADD COLUMN "termsVersion" TEXT;

CREATE INDEX "Payment_companyId_status_periodFrom_idx" ON "Payment"("companyId", "status", "periodFrom");

-- Версията и двата адреса вървят заедно.
ALTER TABLE "PaymentConfig" ADD CONSTRAINT "PaymentConfig_terms_check"
  CHECK (("termsVersion" IS NULL) = ("termsUrl" IS NULL) AND ("termsVersion" IS NULL) = ("dpaUrl" IS NULL));
