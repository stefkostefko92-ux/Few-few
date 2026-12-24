-- Клауза ISTAT на договора (docs/spec/canoni-istat.md, част 2): квотата,
-- „solo aumento" и последната приложена актуализация (годината е ключът за
-- идемпотентност). Добавяща промяна: колони с NULL / подразбиране.

-- AlterTable
ALTER TABLE "contratti" ADD COLUMN     "istatQuota" INTEGER,
ADD COLUMN     "istatSoloAumento" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "istatUltimoAnno" INTEGER,
ADD COLUMN     "istatUltimoAt" TIMESTAMP(3),
ADD COLUMN     "istatUltimoRiferimento" TEXT;
