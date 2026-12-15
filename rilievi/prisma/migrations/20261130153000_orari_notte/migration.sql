-- Рапортът за нощно повикване минава през полунощ (ревюто на Кодаджията, 30 ноември 2026): пристигане в 23:30 и
-- край в 00:40 е верен рапорт за един ден. Проверката на часовете остава само за вида `HH:MM`, без реда им.
ALTER TABLE "Intervento" DROP CONSTRAINT "Intervento_orari_check";
ALTER TABLE "Intervento" ADD CONSTRAINT "Intervento_orari_check" CHECK (
  ("oraArrivo" IS NULL OR "oraArrivo" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND ("oraFine" IS NULL OR "oraFine" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
