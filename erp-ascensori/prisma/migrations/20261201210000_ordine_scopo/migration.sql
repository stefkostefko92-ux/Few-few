-- Подготовка за периодичната проверка (docs/spec/verifica-periodica.md):
-- ординът „техник за деня на проверката" се разпознава по цел, не по предмета.
-- Добавяща промяна: енумерация, колона с NULL и индекс.

-- CreateEnum
CREATE TYPE "ScopoOrdine" AS ENUM ('ASSISTENZA_VERIFICA');

-- AlterTable
ALTER TABLE "ordini_lavoro" ADD COLUMN     "scopo" "ScopoOrdine";

-- CreateIndex
CREATE INDEX "ordini_lavoro_impiantoId_scopo_idx" ON "ordini_lavoro"("impiantoId", "scopo");
