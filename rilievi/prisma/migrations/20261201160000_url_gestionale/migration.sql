-- Адресът на гестионала на фирмата — връзката с ERP Ascensori, етап 0 (src/aziende/gestionale.ts): картата сочи
-- импианта там по матрикулата. Само https и без `?`/`#`/интервали — и в базата, не само във формата.
ALTER TABLE "Azienda" ADD COLUMN "urlGestionale" VARCHAR(200);
ALTER TABLE "Azienda" ADD CONSTRAINT "Azienda_urlGestionale_check" CHECK (
  "urlGestionale" IS NULL OR "urlGestionale" ~ '^https://[^\s?#@]+$'
);
