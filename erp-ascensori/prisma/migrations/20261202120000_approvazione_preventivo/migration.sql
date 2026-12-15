-- Одобрение на офертата онлайн (docs/spec/approvazione-preventivo.md):
-- отпечатъкът на ключа от връзката, срокът ѝ и решението. Добавяща промяна:
-- колони с NULL и уникален индекс (NULL-овете в Postgres са различни —
-- офертите без връзка не се сблъскват).

-- AlterEnum: писмото до офиса за решението.
ALTER TYPE "TipoNotifica" ADD VALUE 'PREVENTIVO_DECISO';

-- AlterTable
ALTER TABLE "preventivi" ADD COLUMN     "approvazioneScadeAt" TIMESTAMP(3),
ADD COLUMN     "approvazioneTokenHash" TEXT,
ADD COLUMN     "decisioneImpronta" TEXT,
ADD COLUMN     "decisioneNota" TEXT,
ADD COLUMN     "decisoAt" TIMESTAMP(3),
ADD COLUMN     "decisoDa" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "preventivi_approvazioneTokenHash_key" ON "preventivi"("approvazioneTokenHash");
