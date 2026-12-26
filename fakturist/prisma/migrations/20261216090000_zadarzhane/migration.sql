-- Задържане при започнало производство: спира 5-годишното триене на заявките за проверка, одита и приетите условия.
ALTER TABLE "Organization" ADD COLUMN "legalHoldSince" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN "legalHoldNote" TEXT;
