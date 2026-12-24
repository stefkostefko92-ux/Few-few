-- Commessa от чернова на AI и таванът на платформата (SPEC инв. 108).
-- Само добавяне: знакът „Da bozza IA“ (по подразбиране false за всички стари) и индекс за броенето по действие.

-- AlterTable
ALTER TABLE "Commessa" ADD COLUMN     "aiDraft" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "AuditLog_action_at_idx" ON "AuditLog"("action", "at");
