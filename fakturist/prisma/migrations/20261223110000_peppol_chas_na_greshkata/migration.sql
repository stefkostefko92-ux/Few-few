-- Часът на грешката при доставчика: закъсняло „изпратено“ отпреди нея не я отменя (ревю, 23.12.2026).
ALTER TABLE "PeppolTransmission" ADD COLUMN "failedAt" TIMESTAMP(3);
