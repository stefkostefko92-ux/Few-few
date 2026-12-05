-- Връзката с Rilievi Impianti (docs/spec/rilievi.md, етап 1): ключът за
-- API-то на Rilievi, шифрован, по един на фирма.

-- CreateTable
CREATE TABLE "integrazioni_rilievi" (
    "id" UUID NOT NULL,
    "chiaveCifrata" TEXT NOT NULL,
    "prefisso" TEXT NOT NULL,
    "verificataAt" TIMESTAMP(3),
    "tenantId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integrazioni_rilievi_pkey" PRIMARY KEY ("id")
);

-- Един ред на фирма — и в еднофирмената инсталация (tenantId NULL):
-- NULLS NOT DISTINCT, иначе два реда с NULL минават (виж src/lib/rls.ts).
CREATE UNIQUE INDEX "integrazioni_rilievi_tenantId_key" ON "integrazioni_rilievi"("tenantId") NULLS NOT DISTINCT;

-- Изолация по фирма (втората линия — виж src/lib/rls.ts).
ALTER TABLE "integrazioni_rilievi" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "integrazioni_rilievi" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "integrazioni_rilievi";
CREATE POLICY tenant_isolation ON "integrazioni_rilievi"
  USING (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  )
  WITH CHECK (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  );
