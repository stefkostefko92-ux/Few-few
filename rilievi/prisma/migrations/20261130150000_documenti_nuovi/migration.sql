-- Документите на асистенцията, направени наново (собственикът, 30 ноември 2026 — „Искам да преработиш напълно
-- изгледа и текстовете на bolla di intervento и buono di lavoro за да нямат нищо общо с това което са сега за да
-- нямаме проблеми с copyright“; изборите му: старите — „Cancellali“, листът за интервенция — „Rapporto per parti“).
-- Старите записи са само в тестовите фирми на собственика; одитът и регистрите по чл. 19 остават.

-- 1. „Rapporto di intervento“ (src/interventi/lavori.ts): вместо точките 01–97 на хартиения блок, смяната (Matt./Pom.)
--    и „Altro“ — часовете, поводът, заварената уредба, редовете с работата, изходът и бележката към клиента.
--    Всички стари листове са във формата с точките (`voci` е NOT NULL) — изтриват се, номерацията на фирмите
--    започва пак от 1.
DELETE FROM "Intervento" WHERE "voci" IS NOT NULL;
UPDATE "Azienda" SET "interventiNumero" = 0 WHERE "interventiNumero" <> 0;

ALTER TABLE "Intervento" DROP COLUMN "turno",
DROP COLUMN "voci",
DROP COLUMN "altro",
ADD COLUMN     "oraArrivo" VARCHAR(5),
ADD COLUMN     "oraFine" VARCHAR(5),
ADD COLUMN     "numeroImpianto" VARCHAR(20),
ADD COLUMN     "motivo" VARCHAR(20),
ADD COLUMN     "segnalazione" VARCHAR(500),
ADD COLUMN     "trovato" VARCHAR(20),
ADD COLUMN     "lavori" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "esito" VARCHAR(20),
ADD COLUMN     "note" VARCHAR(1000);

DROP TYPE "TurnoIntervento";

-- Часовете — `HH:MM`, и краят не преди началото (ако са двата).
ALTER TABLE "Intervento" ADD CONSTRAINT "Intervento_orari_check" CHECK (
  ("oraArrivo" IS NULL OR "oraArrivo" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND ("oraFine" IS NULL OR "oraFine" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND ("oraArrivo" IS NULL OR "oraFine" IS NULL OR "oraFine" >= "oraArrivo")
);

-- Изборите — само стойностите от lavori.ts (MOTIVI, TROVATO, ESITI).
ALTER TABLE "Intervento" ADD CONSTRAINT "Intervento_scelte_check" CHECK (
  ("motivo" IS NULL OR "motivo" IN ('guasto', 'bloccati', 'programmata', 'verifica', 'allarme', 'altro'))
  AND ("trovato" IS NULL OR "trovato" IN ('servizio', 'anomalie', 'fermo'))
  AND ("esito" IS NULL OR "esito" IN ('servizio', 'ricontrollo', 'ricambi', 'sicurezza'))
);

-- Редовете — масив, най-много 20 (MAX_LAVORI); съдържанието им се чете с недоверие (`lavoriSalvati`).
ALTER TABLE "Intervento" ADD CONSTRAINT "Intervento_lavori_check" CHECK (
  jsonb_typeof("lavori") = 'array' AND jsonb_array_length("lavori") <= 20
);

-- Подписаният рапорт казва в какво състояние е оставена уредбата.
ALTER TABLE "Intervento" ADD CONSTRAINT "Intervento_esito_check" CHECK (
  "confermatoAt" IS NULL OR "esito" IS NOT NULL
);
