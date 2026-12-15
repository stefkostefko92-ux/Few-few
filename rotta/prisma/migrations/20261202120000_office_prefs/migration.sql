-- Предпочитанията на офиса са в базата, никога в localStorage (SPEC инв. 50).
ALTER TABLE "User" ADD COLUMN "locale" TEXT NOT NULL DEFAULT 'it';
ALTER TABLE "User" ADD COLUMN "theme" TEXT NOT NULL DEFAULT 'light';
ALTER TABLE "User" ADD CONSTRAINT "User_locale_check" CHECK ("locale" IN ('it', 'en', 'bg'));
ALTER TABLE "User" ADD CONSTRAINT "User_theme_check" CHECK ("theme" IN ('light', 'dark', 'system'));
