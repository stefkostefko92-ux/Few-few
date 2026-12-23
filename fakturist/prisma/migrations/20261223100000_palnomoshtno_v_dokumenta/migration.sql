-- Номерът на пълномощното — в документа, както е бил при издаването (одит 3, №12): ново пълномощно на същата
-- кантора вече не сменя номера в PDF-а на издадените. Не влиза в отпечатъка на веригата (src/ledger/chain.ts).
ALTER TABLE "Document" ADD COLUMN "mandateRef" TEXT;
-- Издадените досега: номерът, който PDF-ът им показва днес, се закрепва.
UPDATE "Document" AS d SET "mandateRef" = m."documentRef" FROM "ClientMandate" AS m WHERE m."id" = d."mandateId";
