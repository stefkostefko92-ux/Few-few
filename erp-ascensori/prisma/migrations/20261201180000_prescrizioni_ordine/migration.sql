-- Предписанията от проверката стават работа (docs/spec/prescrizioni.md):
-- връзка към ордина, който ги изпълнява, и кога/как са приключени.
-- Добавяща промяна: три колони с NULL, уникален индекс и външен ключ.

-- AlterEnum: писмото за последните 15 дни и за изтеклия срок.
ALTER TYPE "TipoNotifica" ADD VALUE 'PRESCRIZIONI';

-- AlterTable
ALTER TABLE "verifiche_impianti" ADD COLUMN     "ordinePrescrizioniId" UUID,
ADD COLUMN     "prescrizioniEsito" TEXT,
ADD COLUMN     "prescrizioniRisolteAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "verifiche_impianti_ordinePrescrizioniId_key" ON "verifiche_impianti"("ordinePrescrizioniId");

-- AddForeignKey
ALTER TABLE "verifiche_impianti" ADD CONSTRAINT "verifiche_impianti_ordinePrescrizioniId_fkey" FOREIGN KEY ("ordinePrescrizioniId") REFERENCES "ordini_lavoro"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Т. 6 от спецификацията и за вече вписаните: следващата проверка на органа
-- за същия импиант покрива предписанията на по-старата. Без това първото
-- пускане при клиент показва всички стари предписания като просрочени.
-- Датата е по Рим (колоната е UTC без часова зона).
UPDATE "verifiche_impianti" AS v
SET "prescrizioniRisolteAt" = n."data",
    "prescrizioniEsito" = 'Superate dalla verifica del ' ||
      to_char(("n"."data" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Rome', 'DD/MM/YYYY')
FROM (
  SELECT DISTINCT ON (a."id") a."id" AS vid, b."data"
  FROM "verifiche_impianti" a
  JOIN "verifiche_impianti" b
    ON b."impiantoId" = a."impiantoId" AND b."data" > a."data"
  WHERE a."prescrizioni" IS NOT NULL AND a."esito" <> 'POSITIVO'
  ORDER BY a."id", b."data" ASC
) AS n
WHERE v."id" = n.vid AND v."prescrizioniRisolteAt" IS NULL;
