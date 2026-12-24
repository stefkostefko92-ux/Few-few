-- „Scheda presa impianto“ (собственикът, 20 декември 2026 — src/prese/): нова таблица, нищо съществуващо не се пипа.
CREATE TABLE "PresaImpianto" (
    "id" TEXT NOT NULL,
    "aziendaId" TEXT NOT NULL,
    "schedaId" TEXT,
    "data" DATE NOT NULL,
    "cliente" VARCHAR(200),
    "indirizzo" VARCHAR(200),
    "matricola" VARCHAR(40),
    "numeroImpianto" VARCHAR(20),
    "esito" VARCHAR(20),
    "dati" JSONB NOT NULL DEFAULT '{}',
    "anomalie" JSONB NOT NULL DEFAULT '[]',
    "firmaTecnico" JSONB,
    "firmaTecnicoNome" VARCHAR(120),
    "firmaCliente" JSONB,
    "firmaClienteNome" VARCHAR(120),
    "confermatoAt" TIMESTAMP(3),
    "impronta" CHAR(64),
    "sigillo" CHAR(64),
    "firmaTecnicoHash" CHAR(64),
    "firmaClienteHash" CHAR(64),
    "confermatoById" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PresaImpianto_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PresaImpianto_aziendaId_createdAt_idx" ON "PresaImpianto"("aziendaId", "createdAt");

CREATE INDEX "PresaImpianto_schedaId_createdAt_idx" ON "PresaImpianto"("schedaId", "createdAt");

CREATE INDEX "PresaImpianto_createdById_idx" ON "PresaImpianto"("createdById");

CREATE INDEX "PresaImpianto_updatedById_idx" ON "PresaImpianto"("updatedById");

CREATE INDEX "PresaImpianto_confermatoById_idx" ON "PresaImpianto"("confermatoById");

CREATE INDEX "PresaImpianto_firmaTecnicoHash_idx" ON "PresaImpianto"("firmaTecnicoHash");

CREATE INDEX "PresaImpianto_firmaClienteHash_idx" ON "PresaImpianto"("firmaClienteHash");

ALTER TABLE "PresaImpianto" ADD CONSTRAINT "PresaImpianto_aziendaId_fkey" FOREIGN KEY ("aziendaId") REFERENCES "Azienda"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PresaImpianto" ADD CONSTRAINT "PresaImpianto_schedaId_fkey" FOREIGN KEY ("schedaId") REFERENCES "Scheda"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PresaImpianto" ADD CONSTRAINT "PresaImpianto_confermatoById_fkey" FOREIGN KEY ("confermatoById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PresaImpianto" ADD CONSTRAINT "PresaImpianto_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PresaImpianto" ADD CONSTRAINT "PresaImpianto_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Чернова: нито подпис, нито име, нито отпечатъци и печат. Потвърдена: двата подписа с имената и отпечатъците им,
-- отпечатъкът и печатът на съдържанието и изходът.
ALTER TABLE "PresaImpianto" ADD CONSTRAINT "PresaImpianto_firme_check" CHECK (
  ("confermatoAt" IS NULL
    AND "firmaTecnico" IS NULL AND "firmaTecnicoNome" IS NULL
    AND "firmaCliente" IS NULL AND "firmaClienteNome" IS NULL
    AND "impronta" IS NULL AND "sigillo" IS NULL
    AND "firmaTecnicoHash" IS NULL AND "firmaClienteHash" IS NULL)
  OR ("confermatoAt" IS NOT NULL
    AND "firmaTecnico" IS NOT NULL AND "firmaTecnicoNome" IS NOT NULL
    AND "firmaCliente" IS NOT NULL AND "firmaClienteNome" IS NOT NULL
    AND "impronta" IS NOT NULL AND "sigillo" IS NOT NULL
    AND "firmaTecnicoHash" IS NOT NULL AND "firmaClienteHash" IS NOT NULL
    AND "esito" IS NOT NULL)
);

-- Изходът — само стойностите от src/prese/campi-tipi.ts (ESITI); `dati` — обект, `anomalie` — масив.
ALTER TABLE "PresaImpianto" ADD CONSTRAINT "PresaImpianto_esito_check" CHECK (
  "esito" IS NULL OR "esito" IN ('completata', 'documentiMancanti', 'riserve', 'sospesa', 'nonPresa')
);
ALTER TABLE "PresaImpianto" ADD CONSTRAINT "PresaImpianto_json_check" CHECK (
  jsonb_typeof("dati") = 'object' AND jsonb_typeof("anomalie") = 'array'
);
