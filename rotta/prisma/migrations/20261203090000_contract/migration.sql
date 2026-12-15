-- Готовият договор от мастър панела (SPEC инв. 67): данните на клиента за следващото генериране.
ALTER TABLE "Company" ADD COLUMN "contractParty" JSONB;
