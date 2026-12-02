-- Анализ на рисковете по метода UNI EN 81-80 → оферта за модернизация
-- (docs/spec/analisi-rischi.md). Нова таблица по фирма, с RLS като всички
-- (втората линия на изолацията — виж src/lib/rls.ts).

-- CreateTable
CREATE TABLE "analisi_rischi" (
    "id" UUID NOT NULL,
    "impiantoId" UUID NOT NULL,
    "data" TIMESTAMP(3) NOT NULL,
    "voci" JSONB NOT NULL DEFAULT '{}',
    "note" TEXT,
    "preventivoId" UUID,
    "utenteId" UUID,
    "tenantId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "analisi_rischi_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "analisi_rischi_preventivoId_key" ON "analisi_rischi"("preventivoId");

-- CreateIndex
CREATE INDEX "analisi_rischi_tenantId_idx" ON "analisi_rischi"("tenantId");

-- CreateIndex
CREATE INDEX "analisi_rischi_impiantoId_idx" ON "analisi_rischi"("impiantoId");

-- AddForeignKey
ALTER TABLE "analisi_rischi" ADD CONSTRAINT "analisi_rischi_impiantoId_fkey" FOREIGN KEY ("impiantoId") REFERENCES "impianti"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analisi_rischi" ADD CONSTRAINT "analisi_rischi_preventivoId_fkey" FOREIGN KEY ("preventivoId") REFERENCES "preventivi"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Изолация по фирма (втората линия — виж src/lib/rls.ts).
ALTER TABLE "analisi_rischi" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "analisi_rischi" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "analisi_rischi";
CREATE POLICY tenant_isolation ON "analisi_rischi"
  USING (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  )
  WITH CHECK (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  );
