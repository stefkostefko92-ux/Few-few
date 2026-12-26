-- Поръчки към доставчици (docs/spec/ordini-fornitore.md): анагрифика на
-- доставчиците, поръчка с редове, предпочитан доставчик на артикула.
-- Трите таблици са по фирма, с RLS като всички (втората линия — src/lib/rls.ts).

-- CreateEnum
CREATE TYPE "StatoOrdineFornitore" AS ENUM ('BOZZA', 'INVIATO', 'PARZIALE', 'RICEVUTO', 'ANNULLATO');

-- AlterTable
ALTER TABLE "articoli_magazzino" ADD COLUMN     "fornitoreId" UUID;

-- CreateTable
CREATE TABLE "fornitori" (
    "id" UUID NOT NULL,
    "ragioneSociale" TEXT NOT NULL,
    "partitaIva" TEXT,
    "email" TEXT,
    "pec" TEXT,
    "telefono" TEXT,
    "indirizzo" TEXT,
    "note" TEXT,
    "attivo" BOOLEAN NOT NULL DEFAULT true,
    "tenantId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fornitori_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ordini_fornitore" (
    "id" UUID NOT NULL,
    "numero" TEXT NOT NULL,
    "fornitoreId" UUID NOT NULL,
    "stato" "StatoOrdineFornitore" NOT NULL DEFAULT 'BOZZA',
    "dataOrdine" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dataPrevista" TIMESTAMP(3),
    "note" TEXT,
    "totale" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "inviatoAt" TIMESTAMP(3),
    "utenteId" UUID,
    "tenantId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ordini_fornitore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "righe_ordine_fornitore" (
    "id" UUID NOT NULL,
    "ordineId" UUID NOT NULL,
    "articoloId" UUID,
    "descrizione" TEXT NOT NULL,
    "quantita" INTEGER NOT NULL,
    "quantitaRicevuta" INTEGER NOT NULL DEFAULT 0,
    "prezzoUnitario" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "tenantId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "righe_ordine_fornitore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fornitori_tenantId_idx" ON "fornitori"("tenantId");

-- CreateIndex
CREATE INDEX "ordini_fornitore_tenantId_idx" ON "ordini_fornitore"("tenantId");

-- CreateIndex
CREATE INDEX "ordini_fornitore_fornitoreId_idx" ON "ordini_fornitore"("fornitoreId");

-- CreateIndex
-- Номерът е по фирма, NULLS NOT DISTINCT: в еднофирмената инсталация
-- `tenantId` е NULL на всеки ред (виж 20260925090000_unici_nulls_not_distinct).
CREATE UNIQUE INDEX "ordini_fornitore_tenantId_numero_key" ON "ordini_fornitore"("tenantId", "numero") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "righe_ordine_fornitore_tenantId_idx" ON "righe_ordine_fornitore"("tenantId");

-- CreateIndex
CREATE INDEX "righe_ordine_fornitore_ordineId_idx" ON "righe_ordine_fornitore"("ordineId");

-- CreateIndex
CREATE INDEX "righe_ordine_fornitore_articoloId_idx" ON "righe_ordine_fornitore"("articoloId");

-- AddForeignKey
ALTER TABLE "articoli_magazzino" ADD CONSTRAINT "articoli_magazzino_fornitoreId_fkey" FOREIGN KEY ("fornitoreId") REFERENCES "fornitori"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ordini_fornitore" ADD CONSTRAINT "ordini_fornitore_fornitoreId_fkey" FOREIGN KEY ("fornitoreId") REFERENCES "fornitori"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "righe_ordine_fornitore" ADD CONSTRAINT "righe_ordine_fornitore_ordineId_fkey" FOREIGN KEY ("ordineId") REFERENCES "ordini_fornitore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "righe_ordine_fornitore" ADD CONSTRAINT "righe_ordine_fornitore_articoloId_fkey" FOREIGN KEY ("articoloId") REFERENCES "articoli_magazzino"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Изолация по фирма (втората линия — виж src/lib/rls.ts).
ALTER TABLE "fornitori" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fornitori" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "fornitori";
CREATE POLICY tenant_isolation ON "fornitori"
  USING (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  )
  WITH CHECK (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  );

-- Изолация по фирма (втората линия — виж src/lib/rls.ts).
ALTER TABLE "ordini_fornitore" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ordini_fornitore" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "ordini_fornitore";
CREATE POLICY tenant_isolation ON "ordini_fornitore"
  USING (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  )
  WITH CHECK (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  );

-- Изолация по фирма (втората линия — виж src/lib/rls.ts).
ALTER TABLE "righe_ordine_fornitore" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "righe_ordine_fornitore" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "righe_ordine_fornitore";
CREATE POLICY tenant_isolation ON "righe_ordine_fornitore"
  USING (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  )
  WITH CHECK (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  );
