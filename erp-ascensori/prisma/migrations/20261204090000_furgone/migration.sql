-- Складът в буса (docs/spec/magazzino-furgone.md, блок C4): наличност по
-- автомобил, източникът на всяко движение, акаунтът ↔ служителят.

-- AlterTable
ALTER TABLE "movimenti_magazzino" ADD COLUMN     "automezzoId" UUID,
ADD COLUMN     "trasferimentoId" UUID;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "dipendenteId" UUID;

-- CreateTable
CREATE TABLE "giacenze_automezzo" (
    "id" UUID NOT NULL,
    "automezzoId" UUID NOT NULL,
    "articoloId" UUID NOT NULL,
    "quantita" INTEGER NOT NULL DEFAULT 0,
    "sogliaMinima" INTEGER,
    "tenantId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "giacenze_automezzo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "giacenze_automezzo_tenantId_idx" ON "giacenze_automezzo"("tenantId");

-- CreateIndex
CREATE INDEX "giacenze_automezzo_articoloId_idx" ON "giacenze_automezzo"("articoloId");

-- CreateIndex
CREATE UNIQUE INDEX "giacenze_automezzo_automezzoId_articoloId_key" ON "giacenze_automezzo"("automezzoId", "articoloId");

-- CreateIndex
CREATE INDEX "movimenti_magazzino_automezzoId_idx" ON "movimenti_magazzino"("automezzoId");

-- CreateIndex
CREATE INDEX "movimenti_magazzino_trasferimentoId_idx" ON "movimenti_magazzino"("trasferimentoId");

-- CreateIndex
CREATE UNIQUE INDEX "users_dipendenteId_key" ON "users"("dipendenteId");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_dipendenteId_fkey" FOREIGN KEY ("dipendenteId") REFERENCES "dipendenti"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimenti_magazzino" ADD CONSTRAINT "movimenti_magazzino_automezzoId_fkey" FOREIGN KEY ("automezzoId") REFERENCES "automezzi"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "giacenze_automezzo" ADD CONSTRAINT "giacenze_automezzo_automezzoId_fkey" FOREIGN KEY ("automezzoId") REFERENCES "automezzi"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "giacenze_automezzo" ADD CONSTRAINT "giacenze_automezzo_articoloId_fkey" FOREIGN KEY ("articoloId") REFERENCES "articoli_magazzino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Наличността в буса не слиза под нула и при грешка в кода: условният
-- UPDATE е първата линия, ограничението — втората. Prisma не го изразява.
ALTER TABLE "giacenze_automezzo" ADD CONSTRAINT "giacenze_automezzo_quantita_check" CHECK ("quantita" >= 0);
ALTER TABLE "giacenze_automezzo" ADD CONSTRAINT "giacenze_automezzo_soglia_check" CHECK ("sogliaMinima" IS NULL OR "sogliaMinima" >= 0);

-- Изолация по фирма (втората линия — виж src/lib/rls.ts).
ALTER TABLE "giacenze_automezzo" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "giacenze_automezzo" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "giacenze_automezzo";
CREATE POLICY tenant_isolation ON "giacenze_automezzo"
  USING (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  )
  WITH CHECK (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  );
