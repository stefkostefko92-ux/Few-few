-- Върнатите суми остават в платеното и с ДДС частта си (SPEC инв. 66): двете или ги няма, или са заедно,
-- върнатото е от 1 цент до цялото плащане, ДДС частта — до ДДС на плащането. Номерът на известието — до 40 знака.
-- NULL в CHECK минава, затова празните колони се проверяват изрично.
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_refund_check" CHECK (
  ("refundedCents" IS NULL AND "refundedVatCents" IS NULL)
  OR (
    "refundedCents" IS NOT NULL AND "refundedVatCents" IS NOT NULL
    AND "refundedCents" BETWEEN 1 AND "totalCents"
    AND "refundedVatCents" BETWEEN 0 AND "vatCents"
  )
);
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_credit_note_number_check" CHECK (
  "creditNoteNumber" IS NULL OR char_length("creditNoteNumber") BETWEEN 1 AND 40
);
