-- Поръчки към доставчици — поправките от прегледа на C3:
-- „Chiudi a saldo“ (частично получена, остатъкът отписан с причина) и
-- позицията на реда (подредбата не зависи от еднакъв `createdAt`).

-- AlterEnum
ALTER TYPE "StatoOrdineFornitore" ADD VALUE 'CHIUSO';

-- AlterTable
ALTER TABLE "ordini_fornitore" ADD COLUMN     "chiusoAt" TIMESTAMP(3),
ADD COLUMN     "motivoChiusura" TEXT;

-- AlterTable
ALTER TABLE "righe_ordine_fornitore" ADD COLUMN     "posizione" INTEGER NOT NULL DEFAULT 0;

-- Заварените редове: позицията по реда на създаване (и по id при равенство).
UPDATE "righe_ordine_fornitore" r
SET "posizione" = x.n
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "ordineId" ORDER BY "createdAt", "id") - 1 AS n
  FROM "righe_ordine_fornitore"
) x
WHERE r."id" = x."id";
