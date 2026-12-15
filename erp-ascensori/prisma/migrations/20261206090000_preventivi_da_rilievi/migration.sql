-- Офертата от Rilievi Impianti (docs/spec/rilievi.md, етап 2): произходът и
-- двата отпечатъка при внасянето. Само добавя.
ALTER TABLE "preventivi" ADD COLUMN "rilieviId" TEXT;
ALTER TABLE "preventivi" ADD COLUMN "rilieviNumero" INTEGER;
ALTER TABLE "preventivi" ADD COLUMN "rilieviImpronta" TEXT;
ALTER TABLE "preventivi" ADD COLUMN "rilieviImprontaErp" TEXT;

-- Произходът и отпечатъците — заедно или никак.
ALTER TABLE "preventivi" ADD CONSTRAINT "preventivi_rilievi_check" CHECK (
  ("rilieviId" IS NULL AND "rilieviNumero" IS NULL AND "rilieviImpronta" IS NULL AND "rilieviImprontaErp" IS NULL)
  OR ("rilieviId" IS NOT NULL AND "rilieviNumero" IS NOT NULL AND "rilieviImpronta" ~ '^[0-9a-f]{64}$' AND "rilieviImprontaErp" ~ '^[0-9a-f]{64}$')
);

-- Една оферта от Rilievi — една жива в гестионала, по фирма. NULLS NOT
-- DISTINCT: в еднофирмената инсталация tenantId е NULL на всеки ред. Без
-- RIFIUTATO: в Rilievi отказаната може да се върне и да бъде приета —
-- тогава се внася наново.
CREATE UNIQUE INDEX "preventivi_tenantId_rilieviId_key" ON "preventivi"("tenantId", "rilieviId") NULLS NOT DISTINCT
  WHERE "rilieviId" IS NOT NULL AND "stato" <> 'RIFIUTATO';
