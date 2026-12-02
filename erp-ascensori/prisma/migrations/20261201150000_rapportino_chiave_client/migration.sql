-- Рапорт без покритие (docs/spec/rapportino-offline.md): ключът от телефона
-- прави повторното подаване безопасно. Добавяща промяна: колона с NULL и
-- уникален индекс (NULL-овете в Postgres са различни — рапортите без ключ
-- не се сблъскват).

-- AlterTable
ALTER TABLE "rapportini" ADD COLUMN     "chiaveClient" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "rapportini_chiaveClient_key" ON "rapportini"("chiaveClient");
