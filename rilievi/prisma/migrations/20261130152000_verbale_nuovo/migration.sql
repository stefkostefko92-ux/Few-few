-- „Verbale di chiusura cantiere“, направен наново (собственикът, 30 ноември 2026 — „Sì, rifallo anche lui“; старите
-- протоколи — „Cancellali“, както рапортите и боновете; src/verbali/voci.ts): вместо редовете на хартиения лист с
-- „Certificato“ и „Verbale positivo“ — частите на уредбата с докъде са предадени и бележка, предадените документи,
-- изходът и резервите. Подписите остават в същите колони: `firmaTecnico` — за изпълняващата фирма,
-- `firmaSupervisore` — за комитента. Всички стари протоколи са с колоната `voci` (NOT NULL) — изтриват се.
DELETE FROM "Verbale" WHERE "voci" IS NOT NULL;

ALTER TABLE "Verbale" DROP COLUMN "voci",
DROP COLUMN "positivo",
ADD COLUMN     "parti" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "documenti" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "esito" VARCHAR(20),
ADD COLUMN     "riserve" VARCHAR(1000);

-- `DROP COLUMN "positivo"` сваля и проверката на подписите, която го назоваваше — тя се връща същата, с изхода
-- вместо „Verbale positivo“. Чернова: нито подпис, нито име, нито отпечатъци и печат. Потвърден: двата подписа с
-- имената и отпечатъците им, отпечатъкът и печатът на съдържанието и изходът.
ALTER TABLE "Verbale" ADD CONSTRAINT "Verbale_firme_check" CHECK (
  ("confermatoAt" IS NULL
    AND "firmaTecnico" IS NULL AND "firmaTecnicoNome" IS NULL
    AND "firmaSupervisore" IS NULL AND "firmaSupervisoreNome" IS NULL
    AND "impronta" IS NULL AND "sigillo" IS NULL
    AND "firmaTecnicoHash" IS NULL AND "firmaSupervisoreHash" IS NULL)
  OR ("confermatoAt" IS NOT NULL
    AND "firmaTecnico" IS NOT NULL AND "firmaTecnicoNome" IS NOT NULL
    AND "firmaSupervisore" IS NOT NULL AND "firmaSupervisoreNome" IS NOT NULL
    AND "impronta" IS NOT NULL AND "sigillo" IS NOT NULL
    AND "firmaTecnicoHash" IS NOT NULL AND "firmaSupervisoreHash" IS NOT NULL
    AND "esito" IS NOT NULL)
);

-- Изходът — само стойностите от voci.ts (ESITI_VERBALE); частите и документите — обекти.
ALTER TABLE "Verbale" ADD CONSTRAINT "Verbale_esito_check" CHECK (
  "esito" IS NULL OR "esito" IN ('consegnato', 'conRiserve', 'nonConsegnato')
);
ALTER TABLE "Verbale" ADD CONSTRAINT "Verbale_json_check" CHECK (
  jsonb_typeof("parti") = 'object' AND jsonb_typeof("documenti") = 'object'
);
