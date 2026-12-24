-- Електронните фактури FatturaPA (SPEC инв. 71).
-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED');

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "iban" TEXT,
ADD COLUMN     "reaNumber" TEXT,
ADD COLUMN     "reaOffice" TEXT,
ADD COLUMN     "regimeFiscale" TEXT NOT NULL DEFAULT 'RF01',
ADD COLUMN     "sdiSeq" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "city" TEXT,
ADD COLUMN     "country" TEXT NOT NULL DEFAULT 'IT',
ADD COLUMN     "pec" TEXT,
ADD COLUMN     "postalCode" TEXT,
ADD COLUMN     "province" TEXT,
ADD COLUMN     "sdiCode" TEXT,
ADD COLUMN     "taxCode" TEXT;

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "customerId" UUID,
ADD COLUMN     "priceCents" INTEGER;

-- CreateTable
CREATE TABLE "Invoice" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "customerId" UUID,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "year" INTEGER,
    "number" INTEGER,
    "issueDate" DATE NOT NULL,
    "dueDate" DATE,
    "paymentMethod" TEXT DEFAULT 'MP05',
    "bollo" BOOLEAN NOT NULL DEFAULT false,
    "splitPayment" BOOLEAN NOT NULL DEFAULT false,
    "causale" TEXT,
    "taxableCents" INTEGER NOT NULL DEFAULT 0,
    "vatCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL DEFAULT 0,
    "progressivo" TEXT,
    "fileName" TEXT,
    "xml" TEXT,
    "xmlSha256" TEXT,
    "snapshot" JSONB,
    "issuedAt" TIMESTAMP(3),
    "issuedById" UUID,
    "sentAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceLine" (
    "id" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "tripId" UUID,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPriceCents" INTEGER NOT NULL,
    "regime" TEXT NOT NULL,
    "vatRate" INTEGER NOT NULL,
    "natura" TEXT,
    "legalRef" TEXT,

    CONSTRAINT "InvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceCounter" (
    "companyId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "InvoiceCounter_pkey" PRIMARY KEY ("companyId","year")
);

-- CreateIndex
CREATE INDEX "Invoice_companyId_issueDate_idx" ON "Invoice"("companyId", "issueDate");

-- CreateIndex
CREATE INDEX "Invoice_customerId_idx" ON "Invoice"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_companyId_year_number_key" ON "Invoice"("companyId", "year", "number");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceLine_tripId_key" ON "InvoiceLine"("tripId");

-- CreateIndex
CREATE INDEX "InvoiceLine_invoiceId_seq_idx" ON "InvoiceLine"("invoiceId", "seq");

-- CreateIndex
CREATE INDEX "InvoiceLine_companyId_idx" ON "InvoiceLine"("companyId");

-- CreateIndex
CREATE INDEX "Trip_customerId_idx" ON "Trip"("customerId");

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceCounter" ADD CONSTRAINT "InvoiceCounter_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Ограниченията: пари в цели центове с таван, ставка в базисни точки, Natura само и винаги при 0 %.
ALTER TABLE "Company"
  ADD CONSTRAINT "Company_regimeFiscale_check" CHECK ("regimeFiscale" ~ '^RF(0[1-9]|1[0-9]|20)$'),
  ADD CONSTRAINT "Company_iban_check" CHECK ("iban" IS NULL OR "iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
  ADD CONSTRAINT "Company_reaOffice_check" CHECK ("reaOffice" IS NULL OR "reaOffice" ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT "Company_sdiSeq_check" CHECK ("sdiSeq" >= 0);
ALTER TABLE "Customer"
  ADD CONSTRAINT "Customer_country_check" CHECK ("country" ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT "Customer_sdiCode_check" CHECK ("sdiCode" IS NULL OR "sdiCode" ~ '^[A-Z0-9]{6,7}$'),
  ADD CONSTRAINT "Customer_taxCode_check" CHECK ("taxCode" IS NULL OR "taxCode" ~ '^[A-Z0-9]{11,16}$');
ALTER TABLE "Trip"
  ADD CONSTRAINT "Trip_priceCents_check" CHECK ("priceCents" IS NULL OR "priceCents" BETWEEN 0 AND 5000000);
ALTER TABLE "Invoice"
  ADD CONSTRAINT "Invoice_issued_check" CHECK (
    "status" = 'DRAFT' OR ("year" IS NOT NULL AND "number" > 0 AND "xml" IS NOT NULL AND "xmlSha256" IS NOT NULL
      AND "progressivo" IS NOT NULL AND "fileName" IS NOT NULL AND "issuedAt" IS NOT NULL)),
  ADD CONSTRAINT "Invoice_totals_check" CHECK (
    "taxableCents" >= 0 AND "vatCents" >= 0 AND "totalCents" = "taxableCents" + "vatCents"),
  ADD CONSTRAINT "Invoice_paymentMethod_check" CHECK ("paymentMethod" IS NULL OR "paymentMethod" ~ '^MP([01][0-9]|2[0-3])$');
ALTER TABLE "InvoiceLine"
  ADD CONSTRAINT "InvoiceLine_quantity_check" CHECK ("quantity" BETWEEN 1 AND 100000),
  ADD CONSTRAINT "InvoiceLine_price_check" CHECK ("unitPriceCents" BETWEEN 0 AND 5000000),
  ADD CONSTRAINT "InvoiceLine_vat_check" CHECK ("vatRate" BETWEEN 0 AND 10000),
  ADD CONSTRAINT "InvoiceLine_natura_check" CHECK (("vatRate" = 0) = ("natura" IS NOT NULL)),
  ADD CONSTRAINT "InvoiceLine_regime_check" CHECK ("regime" IN ('IVA22', 'N2_1_UE', 'N2_1_EXTRA', 'N3_4'));
ALTER TABLE "InvoiceCounter" ADD CONSTRAINT "InvoiceCounter_last_check" CHECK ("last" >= 0);

-- Издадената фактура не се променя и не се трие (чл. 21 DPR 633/72): сменят се само „изпратена“, „платена“ и
-- връзката с клиента (SET NULL). Изключение — изтриването на цялата фирма (Data Act, SPEC инв. 31): тогава
-- редът на фирмата вече го няма.
CREATE FUNCTION rotta_invoice_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'ISSUED' AND EXISTS (SELECT 1 FROM "Company" WHERE "id" = OLD."companyId") THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'issued invoice % is immutable', OLD."id" USING ERRCODE = 'P0001';
    END IF;
    IF (NEW."status", NEW."year", NEW."number", NEW."issueDate", NEW."dueDate", NEW."paymentMethod", NEW."bollo", NEW."splitPayment",
        NEW."causale", NEW."taxableCents", NEW."vatCents", NEW."totalCents", NEW."progressivo", NEW."fileName",
        NEW."xml", NEW."xmlSha256", NEW."snapshot"::text, NEW."issuedAt", NEW."issuedById", NEW."companyId")
       IS DISTINCT FROM
       (OLD."status", OLD."year", OLD."number", OLD."issueDate", OLD."dueDate", OLD."paymentMethod", OLD."bollo", OLD."splitPayment",
        OLD."causale", OLD."taxableCents", OLD."vatCents", OLD."totalCents", OLD."progressivo", OLD."fileName",
        OLD."xml", OLD."xmlSha256", OLD."snapshot"::text, OLD."issuedAt", OLD."issuedById", OLD."companyId") THEN
      RAISE EXCEPTION 'issued invoice % is immutable', OLD."id" USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Invoice_immutable" BEFORE UPDATE OR DELETE ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION rotta_invoice_immutable();

CREATE FUNCTION rotta_invoice_line_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Invoice" i WHERE i."id" = OLD."invoiceId" AND i."status" = 'ISSUED')
     AND EXISTS (SELECT 1 FROM "Company" WHERE "id" = OLD."companyId") THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'lines of issued invoice % are immutable', OLD."invoiceId" USING ERRCODE = 'P0001';
    END IF;
    IF (NEW."invoiceId", NEW."seq", NEW."description", NEW."quantity", NEW."unitPriceCents", NEW."regime", NEW."vatRate",
        NEW."natura", NEW."legalRef")
       IS DISTINCT FROM
       (OLD."invoiceId", OLD."seq", OLD."description", OLD."quantity", OLD."unitPriceCents", OLD."regime", OLD."vatRate",
        OLD."natura", OLD."legalRef") THEN
      RAISE EXCEPTION 'lines of issued invoice % are immutable', OLD."invoiceId" USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "InvoiceLine_immutable" BEFORE UPDATE OR DELETE ON "InvoiceLine"
  FOR EACH ROW EXECUTE FUNCTION rotta_invoice_line_immutable();

-- Нов ред към издадена фактура — също не.
CREATE FUNCTION rotta_invoice_line_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Invoice" i WHERE i."id" = NEW."invoiceId" AND i."status" = 'ISSUED') THEN
    RAISE EXCEPTION 'lines of issued invoice % are immutable', NEW."invoiceId" USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "InvoiceLine_insert" BEFORE INSERT ON "InvoiceLine"
  FOR EACH ROW EXECUTE FUNCTION rotta_invoice_line_insert();
