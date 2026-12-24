-- Т. 8.2: датата на влизане в сила за всеки получател на известието (SPEC инв. 110). Само нова колона.
ALTER TABLE "ContractNoticeDelivery" ADD COLUMN     "effectiveOn" TEXT;
