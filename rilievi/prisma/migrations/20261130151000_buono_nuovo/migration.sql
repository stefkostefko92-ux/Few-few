-- „Buono di lavoro“, направен наново (собственикът, 30 ноември 2026 — „Искам да преработиш напълно изгледа и
-- текстовете на bolla di intervento и buono di lavoro …“; изборите му: старите — „Cancellali“, бонът — „Lavori,
-- materiali, verifiche nostre“; src/buoni/voci.ts): вместо данните, последователностите, шестте проверки и четирите
-- подписа на хартиения лист — обектът, работата по части, материалите, нашите проверки при предаването,
-- безопасността и спиранията, два подписа долу (отговорникът на работите и комитентът). Всички стари бонове са с
-- колоната `sequenze` (NOT NULL) — изтриват се; подписите им падат с тях (ON DELETE CASCADE).
DELETE FROM "BuonoLavoro" WHERE "sequenze" IS NOT NULL;

ALTER TABLE "BuonoLavoro" DROP CONSTRAINT "BuonoLavoro_json_check";

ALTER TABLE "BuonoLavoro" DROP COLUMN "dataConferma",
DROP COLUMN "geometra",
DROP COLUMN "ordine",
DROP COLUMN "offerta",
DROP COLUMN "ubicazione",
DROP COLUMN "sequenze",
DROP COLUMN "controlli",
DROP COLUMN "noteControlli",
DROP COLUMN "sospensioni",
ADD COLUMN     "committente" VARCHAR(120),
ADD COLUMN     "indirizzo" VARCHAR(200),
ADD COLUMN     "riferimento" VARCHAR(60),
ADD COLUMN     "responsabile" VARCHAR(80),
ADD COLUMN     "lavori" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "materiali" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "verifiche" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "sicurezza" VARCHAR(2000),
ADD COLUMN     "interruzioni" VARCHAR(4000);

-- Редовете — масиви до 30 (MAX_LAVORI, MAX_MATERIALI), проверките — обект; съдържанието се чете с недоверие (dati.ts).
ALTER TABLE "BuonoLavoro" ADD CONSTRAINT "BuonoLavoro_json_check" CHECK (
  jsonb_typeof("lavori") = 'array' AND jsonb_array_length("lavori") <= 30
  AND jsonb_typeof("materiali") = 'array' AND jsonb_array_length("materiali") <= 30
  AND jsonb_typeof("verifiche") = 'object'
);

-- Местата на подписите: редът с работа (`l-<id>`), проверката (`v-<ключ>`), подписът долу (`f-<ключ>`).
ALTER TABLE "BuonoFirma" DROP CONSTRAINT "BuonoFirma_posto_check";
ALTER TABLE "BuonoFirma" ADD CONSTRAINT "BuonoFirma_posto_check" CHECK (
  "posto" ~ '^(l-[0-9a-f]{8}|v-[A-Za-z]{1,20}|f-[A-Za-z]{1,20})$'
);
