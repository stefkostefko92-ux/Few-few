-- v61 — напомняне за нерешена кандидатура (заявка на собственика, 15.12.2026).
-- docs/APPLICATION_REVIEW_SPEC.md (А8–А11). Само адитивни колони с подразбиране —
-- заварените форми са с изключено напомняне, заварените кандидатури — с 0 пратени.

ALTER TABLE "forms" ADD COLUMN "reminderRoleIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "forms" ADD COLUMN "reminderAfterHours" INTEGER;

ALTER TABLE "applications" ADD COLUMN "remindersSent" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "applications" ADD COLUMN "lastRemindedAt" TIMESTAMP(3);

-- Напомнянето търси чакащите кандидатури по форма на всеки 5 минути.
CREATE INDEX "applications_formId_status_idx" ON "applications"("formId", "status");
