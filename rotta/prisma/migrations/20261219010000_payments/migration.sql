-- Плащанията и подизпълнителите (SPEC инв. 95): плащанията по фактурите, условията на клиента, подизпълнителите,
-- разходът SUBCONTRACT към тях, фактурите им и съгласието за subvezione в договора.

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "paymentDays" INTEGER,
ADD COLUMN     "paymentEndOfMonth" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "TransportContract" ADD COLUMN     "subcontractConsent" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "TripCost" ADD COLUMN     "carrierId" UUID;

-- CreateTable
CREATE TABLE "InvoicePayment" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "paidOn" DATE NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoicePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Carrier" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "vatNumber" TEXT,
    "alboNumber" TEXT,
    "regularityCheckedOn" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Carrier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CarrierInvoice" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "carrierId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "issueDate" DATE NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "paidOn" DATE,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CarrierInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvoicePayment_invoiceId_paidOn_idx" ON "InvoicePayment"("invoiceId", "paidOn");

-- CreateIndex
CREATE INDEX "InvoicePayment_companyId_idx" ON "InvoicePayment"("companyId");

-- CreateIndex
CREATE INDEX "Carrier_companyId_name_idx" ON "Carrier"("companyId", "name");

-- CreateIndex
CREATE INDEX "CarrierInvoice_companyId_dueDate_idx" ON "CarrierInvoice"("companyId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "CarrierInvoice_carrierId_year_number_key" ON "CarrierInvoice"("carrierId", "year", "number");

-- CreateIndex
CREATE INDEX "TripCost_carrierId_idx" ON "TripCost"("carrierId");

-- AddForeignKey
ALTER TABLE "TripCost" ADD CONSTRAINT "TripCost_carrierId_fkey" FOREIGN KEY ("carrierId") REFERENCES "Carrier"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoicePayment" ADD CONSTRAINT "InvoicePayment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoicePayment" ADD CONSTRAINT "InvoicePayment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Carrier" ADD CONSTRAINT "Carrier_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CarrierInvoice" ADD CONSTRAINT "CarrierInvoice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CarrierInvoice" ADD CONSTRAINT "CarrierInvoice_carrierId_fkey" FOREIGN KEY ("carrierId") REFERENCES "Carrier"("id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- Границите на API-то и в базата.
ALTER TABLE "Customer"
  ADD CONSTRAINT "Customer_paymentDays_check" CHECK ("paymentDays" IS NULL OR "paymentDays" BETWEEN 0 AND 365);
ALTER TABLE "InvoicePayment"
  ADD CONSTRAINT "InvoicePayment_amount_check" CHECK ("amountCents" > 0),
  ADD CONSTRAINT "InvoicePayment_note_check" CHECK ("note" IS NULL OR char_length("note") <= 200);
ALTER TABLE "Carrier"
  ADD CONSTRAINT "Carrier_name_check" CHECK (char_length("name") BETWEEN 1 AND 200),
  ADD CONSTRAINT "Carrier_vat_check" CHECK ("vatNumber" IS NULL OR char_length("vatNumber") <= 30),
  ADD CONSTRAINT "Carrier_albo_check" CHECK ("alboNumber" IS NULL OR char_length("alboNumber") <= 30);
ALTER TABLE "CarrierInvoice"
  ADD CONSTRAINT "CarrierInvoice_number_check" CHECK (char_length("number") BETWEEN 1 AND 40),
  ADD CONSTRAINT "CarrierInvoice_year_check" CHECK ("year" = EXTRACT(YEAR FROM "issueDate")),
  ADD CONSTRAINT "CarrierInvoice_amount_check" CHECK ("amountCents" > 0),
  ADD CONSTRAINT "CarrierInvoice_paid_check" CHECK ("paidOn" IS NULL OR "paidOn" >= "issueDate"),
  ADD CONSTRAINT "CarrierInvoice_note_check" CHECK ("note" IS NULL OR char_length("note") <= 200);
-- Подизпълнител само при разход „subvezione“.
ALTER TABLE "TripCost"
  ADD CONSTRAINT "TripCost_carrier_check" CHECK ("carrierId" IS NULL OR "kind" = 'SUBCONTRACT');

-- Плащане само по издадена фактура на същата фирма (защита и под услугата, която заключва фактурата).
CREATE FUNCTION rotta_invoice_payment_issued() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "Invoice"
    WHERE "id" = NEW."invoiceId" AND "companyId" = NEW."companyId" AND "status" = 'ISSUED'
  ) THEN
    RAISE EXCEPTION 'payment requires an issued invoice of the same company' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "InvoicePayment_issued" BEFORE INSERT OR UPDATE ON "InvoicePayment"
  FOR EACH ROW EXECUTE FUNCTION rotta_invoice_payment_issued();

-- Досегашното „pagata“: едно плащане за цялото дължимо (при split payment — основата), с датата в Италия.
INSERT INTO "InvoicePayment" ("id", "companyId", "invoiceId", "paidOn", "amountCents", "createdAt")
SELECT gen_random_uuid(), i."companyId", i."id",
       GREATEST(i."issueDate", (i."paidAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Rome')::date),
       CASE WHEN i."splitPayment" THEN i."taxableCents" ELSE i."totalCents" END,
       i."paidAt"
FROM "Invoice" i
WHERE i."status" = 'ISSUED' AND i."paidAt" IS NOT NULL
  AND (CASE WHEN i."splitPayment" THEN i."taxableCents" ELSE i."totalCents" END) > 0;
