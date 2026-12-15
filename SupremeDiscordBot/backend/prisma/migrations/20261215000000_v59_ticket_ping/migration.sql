-- v59 — избор кого тагва ботът при нов тикет (заявка на собственика, 15.12.2026).
-- Адитивна: две колони с подразбиране. Заварените панели получават "SUPPORT" —
-- тагват ролите за поддръжка точно както досега.

ALTER TABLE "panels" ADD COLUMN "pingMode" TEXT NOT NULL DEFAULT 'SUPPORT';
ALTER TABLE "panels" ADD COLUMN "pingRoleIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
