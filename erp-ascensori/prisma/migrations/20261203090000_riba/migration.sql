-- Ri.Ba. (docs/spec/riba.md): кодът SIA на кредитора, банката на длъжника
-- (само ABI/CAB), дистинтата и ефектите. Двете таблици — по фирма, с RLS.

-- CreateEnum
CREATE TYPE "StatoEffettoRiba" AS ENUM ('PRESENTATO', 'PAGATO', 'INSOLUTO');

-- AlterTable
ALTER TABLE "amministratori" ADD COLUMN     "abiAppoggio" TEXT,
ADD COLUMN     "cabAppoggio" TEXT;

-- AlterTable
ALTER TABLE "condomini" ADD COLUMN     "abiAppoggio" TEXT,
ADD COLUMN     "cabAppoggio" TEXT;

-- AlterTable
ALTER TABLE "dati_azienda" ADD COLUMN     "codiceSia" TEXT;

-- CreateTable
CREATE TABLE "distinte_riba" (
    "id" UUID NOT NULL,
    "numero" TEXT NOT NULL,
    "nomeSupporto" TEXT NOT NULL,
    "dataCreazione" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "numeroEffetti" INTEGER NOT NULL,
    "totale" DECIMAL(12,2) NOT NULL,
    "contenuto" TEXT NOT NULL,
    "utenteId" UUID,
    "tenantId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "distinte_riba_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "effetti_riba" (
    "id" UUID NOT NULL,
    "distintaId" UUID NOT NULL,
    "fatturaId" UUID NOT NULL,
    "progressivo" INTEGER NOT NULL,
    "numeroRicevuta" INTEGER NOT NULL,
    "scadenza" TIMESTAMP(3) NOT NULL,
    "importo" DECIMAL(12,2) NOT NULL,
    "riferimento" TEXT NOT NULL,
    "condominioId" UUID,
    "amministratoreId" UUID,
    "debitore" TEXT NOT NULL,
    "codiceFiscale" TEXT NOT NULL,
    "indirizzo" TEXT NOT NULL,
    "cap" TEXT NOT NULL,
    "citta" TEXT NOT NULL,
    "provincia" TEXT,
    "abi" TEXT NOT NULL,
    "cab" TEXT NOT NULL,
    "stato" "StatoEffettoRiba" NOT NULL DEFAULT 'PRESENTATO',
    "esitoAt" TIMESTAMP(3),
    "nota" TEXT,
    "pagamentoId" UUID,
    "tenantId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "effetti_riba_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "distinte_riba_tenantId_idx" ON "distinte_riba"("tenantId");

-- CreateIndex
-- Номерът е по фирма, NULLS NOT DISTINCT (виж 20260925090000_unici_nulls_not_distinct).
CREATE UNIQUE INDEX "distinte_riba_tenantId_numero_key" ON "distinte_riba"("tenantId", "numero") NULLS NOT DISTINCT;

-- CreateIndex
CREATE UNIQUE INDEX "effetti_riba_pagamentoId_key" ON "effetti_riba"("pagamentoId");

-- CreateIndex
CREATE INDEX "effetti_riba_tenantId_idx" ON "effetti_riba"("tenantId");

-- CreateIndex
CREATE INDEX "effetti_riba_fatturaId_idx" ON "effetti_riba"("fatturaId");

-- CreateIndex
CREATE UNIQUE INDEX "effetti_riba_distintaId_progressivo_key" ON "effetti_riba"("distintaId", "progressivo");

-- AddForeignKey
ALTER TABLE "effetti_riba" ADD CONSTRAINT "effetti_riba_distintaId_fkey" FOREIGN KEY ("distintaId") REFERENCES "distinte_riba"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "effetti_riba" ADD CONSTRAINT "effetti_riba_fatturaId_fkey" FOREIGN KEY ("fatturaId") REFERENCES "fatture"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "effetti_riba" ADD CONSTRAINT "effetti_riba_condominioId_fkey" FOREIGN KEY ("condominioId") REFERENCES "condomini"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "effetti_riba" ADD CONSTRAINT "effetti_riba_amministratoreId_fkey" FOREIGN KEY ("amministratoreId") REFERENCES "amministratori"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "effetti_riba" ADD CONSTRAINT "effetti_riba_pagamentoId_fkey" FOREIGN KEY ("pagamentoId") REFERENCES "pagamenti"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Най-много ЕДИН жив ефект (представен или платен) на фактура: две
-- едновременни дистинти не могат да поискат една сума два пъти от банката
-- на длъжника. Prisma не изразява частичен индекс — само тук.
CREATE UNIQUE INDEX "effetti_riba_fattura_viva_key" ON "effetti_riba"("fatturaId") WHERE "stato" IN ('PRESENTATO', 'PAGATO');

-- Изолация по фирма (втората линия — виж src/lib/rls.ts).
ALTER TABLE "distinte_riba" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "distinte_riba" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "distinte_riba";
CREATE POLICY tenant_isolation ON "distinte_riba"
  USING (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  )
  WITH CHECK (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  );

-- Изолация по фирма (втората линия — виж src/lib/rls.ts).
ALTER TABLE "effetti_riba" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "effetti_riba" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "effetti_riba";
CREATE POLICY tenant_isolation ON "effetti_riba"
  USING (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  )
  WITH CHECK (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  );
