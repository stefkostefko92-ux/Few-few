-- Рапортът за интервенция като в Rilievi, с отпечатък и печат (docs/spec/rapporto-intervento.md, Фаза 3а).
-- Само добавя колони и CHECK-ове; сменя ЕДИН външен ключ: ордин с рапорт не се трие (F6).

-- CreateEnum
CREATE TYPE "StatoArrivoImpianto" AS ENUM ('IN_SERVIZIO', 'CON_ANOMALIE', 'FERMO');

-- CreateEnum
CREATE TYPE "StatoPartenzaImpianto" AS ENUM ('IN_SERVIZIO', 'DA_RICONTROLLARE', 'IN_ATTESA_RICAMBI', 'FERMO_PER_SICUREZZA');

-- AlterTable
ALTER TABLE "rapportini" ADD COLUMN     "altriTecnici" VARCHAR(200),
ADD COLUMN     "confermatoAt" TIMESTAMP(3),
ADD COLUMN     "confermatoDa" UUID,
ADD COLUMN     "etichettaSigillo" VARCHAR(40),
ADD COLUMN     "firmaClienteHash" CHAR(64),
ADD COLUMN     "firmaTecnico" TEXT,
ADD COLUMN     "firmaTecnicoHash" CHAR(64),
ADD COLUMN     "firmaTecnicoNome" VARCHAR(120),
ADD COLUMN     "impronta" CHAR(64),
ADD COLUMN     "istantanea" JSONB,
ADD COLUMN     "lavori" JSONB,
ADD COLUMN     "noteCliente" VARCHAR(1000),
ADD COLUMN     "oraArrivo" VARCHAR(5),
ADD COLUMN     "oraFine" VARCHAR(5),
ADD COLUMN     "proveFunzionamento" BOOLEAN,
ADD COLUMN     "segnalato" VARCHAR(500),
ADD COLUMN     "sigillo" CHAR(64),
ADD COLUMN     "sigilloKid" CHAR(16),
ADD COLUMN     "statoArrivo" "StatoArrivoImpianto",
ADD COLUMN     "statoPartenza" "StatoPartenzaImpianto",
ADD COLUMN     "storicoDaSigillare" BOOLEAN NOT NULL DEFAULT false;

-- Подписаните ДОСЕГА — за еднократния печат при старта (F1). Подписаните после минават само през потвърждението.
UPDATE "rapportini" SET "storicoDaSigillare" = true WHERE "firmatoAt" IS NOT NULL;

-- CreateIndex
CREATE INDEX "rapportini_firmaTecnicoHash_idx" ON "rapportini"("firmaTecnicoHash");

-- CreateIndex
CREATE INDEX "rapportini_firmaClienteHash_idx" ON "rapportini"("firmaClienteHash");

-- Ордин с рапорт не се трие (F6): подписаният рапорт не изчезва с ордина, а материалите са движили склада.
ALTER TABLE "rapportini" DROP CONSTRAINT "rapportini_ordineLavoroId_fkey";
ALTER TABLE "rapportini" ADD CONSTRAINT "rapportini_ordineLavoroId_fkey" FOREIGN KEY ("ordineLavoroId") REFERENCES "ordini_lavoro"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Часовете „HH:MM“; редовете с работа — масив до 20.
ALTER TABLE "rapportini" ADD CONSTRAINT "rapportini_ore_check" CHECK (
  ("oraArrivo" IS NULL OR "oraArrivo" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND ("oraFine" IS NULL OR "oraFine" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
ALTER TABLE "rapportini" ADD CONSTRAINT "rapportini_lavori_check" CHECK (
  "lavori" IS NULL OR (jsonb_typeof("lavori") = 'array' AND jsonb_array_length("lavori") <= 20)
);

-- Печатът (т. 9): потвърждение ⇔ печат ⇔ отпечатък ⇔ ключ ⇔ снимка ⇔ етикет; с потвърждение — и подписан.
-- Новият етикет иска двата подписа, хешовете им, имената, състоянието при тръгване и кой е потвърдил.
ALTER TABLE "rapportini" ADD CONSTRAINT "rapportini_sigillo_check" CHECK (
  (("confermatoAt" IS NULL) = ("sigillo" IS NULL))
  AND (("sigillo" IS NULL) = ("impronta" IS NULL))
  AND (("sigillo" IS NULL) = ("sigilloKid" IS NULL))
  AND (("sigillo" IS NULL) = ("istantanea" IS NULL))
  AND (("sigillo" IS NULL) = ("etichettaSigillo" IS NULL))
  AND ("etichettaSigillo" IS NULL OR "etichettaSigillo" IN ('erp/rapporto/v1', 'erp/rapporto/legacy/v1'))
  AND ("confermatoAt" IS NULL OR "firmatoAt" IS NOT NULL)
  AND ("etichettaSigillo" IS DISTINCT FROM 'erp/rapporto/v1' OR (
    "statoPartenza" IS NOT NULL
    AND "firmaTecnico" IS NOT NULL AND "firmaCliente" IS NOT NULL
    AND "firmaTecnicoHash" IS NOT NULL AND "firmaClienteHash" IS NOT NULL
    AND "firmaTecnicoNome" IS NOT NULL AND "firmatarioNome" IS NOT NULL
    AND "confermatoDa" IS NOT NULL
  ))
  AND ("etichettaSigillo" IS DISTINCT FROM 'erp/rapporto/legacy/v1' OR "firmaCliente" IS NOT NULL)
);
