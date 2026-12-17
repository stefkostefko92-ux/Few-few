-- Частичното връщане и кредитното известие (SPEC инв. 66): само нови колони, нищо не се трие.
-- Досегашните връщания бяха винаги за цялото плащане — затова се попълват с цялата сума и целия ДДС.
ALTER TABLE "Payment" ADD COLUMN     "creditNoteDate" TIMESTAMP(3),
ADD COLUMN     "creditNoteNumber" TEXT,
ADD COLUMN     "creditNotedAt" TIMESTAMP(3),
ADD COLUMN     "refundedCents" INTEGER,
ADD COLUMN     "refundedVatCents" INTEGER;

UPDATE "Payment" SET "refundedCents" = "totalCents", "refundedVatCents" = "vatCents"
WHERE "status" = 'REFUNDED' AND "refundedCents" IS NULL;
