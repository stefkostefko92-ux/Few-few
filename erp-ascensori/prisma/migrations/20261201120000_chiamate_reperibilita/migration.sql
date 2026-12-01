-- Повиквания, дежурства и сигнал от QR (docs/spec/chiamate.md).
-- Добавяща промяна: две нови таблици, нови стойности в енумерация. Нищо
-- съществуващо не се пипа.
--
-- Номерът на повикването е по фирма → индексът е NULLS NOT DISTINCT (иначе в
-- еднофирмена инсталация две едновременни повиквания получават един номер —
-- миграция 20260925090000). Двете таблици влизат под RLS като останалите.

-- CreateEnum
CREATE TYPE "CanaleChiamata" AS ENUM ('TELEFONO', 'QR', 'EMAIL', 'PORTALE', 'TELEALLARME');

-- CreateEnum
CREATE TYPE "TipoChiamata" AS ENUM ('PERSONA_BLOCCATA', 'GUASTO_FERMO', 'GUASTO_IN_SERVIZIO', 'ALTRO');

-- CreateEnum
CREATE TYPE "StatoChiamata" AS ENUM ('NUOVA', 'IN_GESTIONE', 'CHIUSA', 'ANNULLATA');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoNotifica" ADD VALUE 'CHIAMATA_NUOVA';
ALTER TYPE "TipoNotifica" ADD VALUE 'CHIAMATA_ASSEGNATA';

-- CreateTable
CREATE TABLE "chiamate" (
    "id" UUID NOT NULL,
    "numero" TEXT NOT NULL,
    "canale" "CanaleChiamata" NOT NULL DEFAULT 'TELEFONO',
    "tipo" "TipoChiamata" NOT NULL,
    "stato" "StatoChiamata" NOT NULL DEFAULT 'NUOVA',
    "ricevutaAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "descrizione" TEXT,
    "nomeChiamante" TEXT,
    "telefonoChiamante" TEXT,
    "esito" TEXT,
    "chiusaAt" TIMESTAMP(3),
    "codicePubblico" TEXT,
    "impiantoId" UUID,
    "ordineLavoroId" UUID,
    "registrataDa" TEXT,
    "tenantId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chiamate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "turni_reperibilita" (
    "id" UUID NOT NULL,
    "dipendenteId" UUID NOT NULL,
    "inizio" TIMESTAMP(3) NOT NULL,
    "fine" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "tenantId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "turni_reperibilita_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "chiamate_codicePubblico_key" ON "chiamate"("codicePubblico");

-- CreateIndex
CREATE UNIQUE INDEX "chiamate_ordineLavoroId_key" ON "chiamate"("ordineLavoroId");

-- CreateIndex
CREATE INDEX "chiamate_tenantId_stato_idx" ON "chiamate"("tenantId", "stato");

-- CreateIndex
CREATE INDEX "chiamate_impiantoId_idx" ON "chiamate"("impiantoId");

-- CreateIndex
CREATE UNIQUE INDEX "chiamate_tenantId_numero_key" ON "chiamate"("tenantId", "numero") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "turni_reperibilita_tenantId_inizio_idx" ON "turni_reperibilita"("tenantId", "inizio");

-- AddForeignKey
ALTER TABLE "chiamate" ADD CONSTRAINT "chiamate_impiantoId_fkey" FOREIGN KEY ("impiantoId") REFERENCES "impianti"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chiamate" ADD CONSTRAINT "chiamate_ordineLavoroId_fkey" FOREIGN KEY ("ordineLavoroId") REFERENCES "ordini_lavoro"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turni_reperibilita" ADD CONSTRAINT "turni_reperibilita_dipendenteId_fkey" FOREIGN KEY ("dipendenteId") REFERENCES "dipendenti"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Изолация по фирма (втората линия — виж src/lib/rls.ts).
ALTER TABLE "chiamate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chiamate" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "chiamate";
CREATE POLICY tenant_isolation ON "chiamate"
  USING (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  )
  WITH CHECK (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  );

-- Изолация по фирма (втората линия — виж src/lib/rls.ts).
ALTER TABLE "turni_reperibilita" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "turni_reperibilita" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "turni_reperibilita";
CREATE POLICY tenant_isolation ON "turni_reperibilita"
  USING (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  )
  WITH CHECK (
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '*')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '-'), ''), '*')::uuid)
  );
