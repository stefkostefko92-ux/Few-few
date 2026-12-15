-- Публичното API и уебхуците (SPEC инв. 104–105).
-- CreateEnum
CREATE TYPE "WebhookDeliveryStatus" AS ENUM ('PENDING', 'DELIVERED', 'FAILED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "AcceptanceSubject" ADD VALUE 'API';

-- AlterEnum
ALTER TYPE "AppModule" ADD VALUE 'API';

-- AlterTable
ALTER TABLE "Commessa" ADD COLUMN     "externalId" TEXT;

-- CreateTable
CREATE TABLE "ApiKey" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "scopes" TEXT[],
    "secretHash" TEXT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedById" UUID,
    "customerId" UUID,

    CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEndpoint" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "events" TEXT[],
    "secretEnc" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "disabledAt" TIMESTAMP(3),
    "disabledReason" TEXT,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "customerId" UUID,

    CONSTRAINT "WebhookEndpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookDelivery" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "endpointId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "eventType" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "status" "WebhookDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastStatus" INTEGER,
    "lastError" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ApiKey_companyId_revokedAt_idx" ON "ApiKey"("companyId", "revokedAt");

-- CreateIndex
CREATE INDEX "ApiKey_customerId_idx" ON "ApiKey"("customerId");

-- CreateIndex
CREATE INDEX "WebhookEndpoint_companyId_idx" ON "WebhookEndpoint"("companyId");

-- CreateIndex
CREATE INDEX "WebhookEndpoint_customerId_idx" ON "WebhookEndpoint"("customerId");

-- CreateIndex
CREATE INDEX "WebhookDelivery_status_nextAttemptAt_idx" ON "WebhookDelivery"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "WebhookDelivery_endpointId_createdAt_idx" ON "WebhookDelivery"("endpointId", "createdAt");

-- CreateIndex
CREATE INDEX "WebhookDelivery_companyId_idx" ON "WebhookDelivery"("companyId");

-- CreateIndex
CREATE INDEX "WebhookDelivery_createdAt_idx" ON "WebhookDelivery"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Commessa_companyId_customerId_externalId_key" ON "Commessa"("companyId", "customerId", "externalId");

-- AddForeignKey
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
-- Изтрит клиент отнася и ключа си: ключ за един клиент никога не става ключ за цялата фирма.
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookDelivery" ADD CONSTRAINT "WebhookDelivery_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookDelivery" ADD CONSTRAINT "WebhookDelivery_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "WebhookEndpoint"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Обхватите и събитията са затворени списъци, поне един (инв. 104, 105).
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_scopes_check" CHECK (
  "scopes" IS NOT NULL AND cardinality("scopes") > 0
  AND "scopes" <@ ARRAY['trips:read', 'orders:write', 'pod:read']::TEXT[]
);
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_name_check" CHECK (char_length("name") BETWEEN 1 AND 60);
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_events_check" CHECK (
  "events" IS NOT NULL AND cardinality("events") > 0
  AND "events" <@ ARRAY['trip.created', 'trip.status_changed', 'stop.status_changed', 'stop.delayed']::TEXT[]
);
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_url_check" CHECK (
  char_length("url") <= 500 AND "url" LIKE 'https://%'
);
ALTER TABLE "Commessa" ADD CONSTRAINT "Commessa_externalId_check" CHECK (
  "externalId" IS NULL OR char_length("externalId") BETWEEN 1 AND 64
);

-- Събитията пише базата в транзакцията на промяната: нито един път на запис не ги пропуска (инв. 105).
-- Само при включен модул и активен адрес, абониран за събитието; едно събитие — едно id за всички адреси.
-- Адрес за един клиент получава събитието само ако клиентът е сред `p_customers` (правилото на портала, инв. 73).
CREATE FUNCTION "webhook_enqueue"(p_company UUID, p_type TEXT, p_data JSONB, p_customers UUID[])
RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  -- Едно събитие — едно id за всички адреси (изчислено веднъж, не на ред).
  v_event UUID := gen_random_uuid();
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "ModuleConsent" WHERE "companyId" = p_company AND "module"::TEXT = 'API'
  ) THEN
    RETURN;
  END IF;
  INSERT INTO "WebhookDelivery" ("id", "companyId", "endpointId", "eventId", "eventType", "data")
  SELECT gen_random_uuid(), p_company, e."id", v_event, p_type, p_data
  FROM "WebhookEndpoint" e
  WHERE e."companyId" = p_company AND e."active" AND p_type = ANY (e."events")
    AND (e."customerId" IS NULL OR e."customerId" = ANY (p_customers));
END;
$$;

CREATE FUNCTION "webhook_iso"(t TIMESTAMP(3)) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT to_char(t, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- Курсът стига до възложителя си и до клиентите на спирките му. При създаване спирките още ги няма:
-- клиентът на спирка научава за курса от събитията на своите спирки.
CREATE FUNCTION "webhook_trip"() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM "webhook_enqueue"(
    NEW."companyId",
    CASE WHEN TG_OP = 'INSERT' THEN 'trip.created' ELSE 'trip.status_changed' END,
    jsonb_build_object(
      'tripId', NEW."id",
      'reference', NEW."reference",
      'date', to_char(NEW."date", 'YYYY-MM-DD'),
      'status', NEW."status"::TEXT
    ),
    ARRAY[NEW."customerId"] || ARRAY(
      SELECT DISTINCT s."customerId" FROM "Stop" s
      WHERE s."tripId" = NEW."id" AND s."customerId" IS NOT NULL
    )
  );
  RETURN NULL;
END;
$$;

CREATE TRIGGER "Trip_webhook_insert" AFTER INSERT ON "Trip"
  FOR EACH ROW EXECUTE FUNCTION "webhook_trip"();
CREATE TRIGGER "Trip_webhook_status" AFTER UPDATE OF "status" ON "Trip"
  FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status") EXECUTE FUNCTION "webhook_trip"();

-- „Rientro in sede“ (инв. 89) е на превозвача — не поражда събитие.
CREATE FUNCTION "webhook_stop_status"() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM "webhook_enqueue"(
    NEW."companyId",
    'stop.status_changed',
    jsonb_build_object(
      'tripId', NEW."tripId",
      'stopId', NEW."id",
      'seq', NEW."seq",
      'kind', NEW."kind"::TEXT,
      'status', NEW."status"::TEXT,
      'completedAt', "webhook_iso"(NEW."completedAt"),
      'outcomeCode', NEW."outcomeCode"
    ),
    ARRAY[NEW."customerId", (SELECT t."customerId" FROM "Trip" t WHERE t."id" = NEW."tripId")]
  );
  RETURN NULL;
END;
$$;

CREATE FUNCTION "webhook_stop_delayed"() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM "webhook_enqueue"(
    NEW."companyId",
    'stop.delayed',
    jsonb_build_object(
      'tripId', NEW."tripId",
      'stopId', NEW."id",
      'seq', NEW."seq",
      'etaAt', "webhook_iso"(NEW."delayEtaAt")
    ),
    ARRAY[NEW."customerId", (SELECT t."customerId" FROM "Trip" t WHERE t."id" = NEW."tripId")]
  );
  RETURN NULL;
END;
$$;

CREATE TRIGGER "Stop_webhook_status" AFTER UPDATE OF "status" ON "Stop"
  FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status" AND NEW."kind" <> 'RETURN')
  EXECUTE FUNCTION "webhook_stop_status"();
CREATE TRIGGER "Stop_webhook_delayed" AFTER UPDATE OF "delayEtaAt" ON "Stop"
  FOR EACH ROW WHEN (
    NEW."delayEtaAt" IS NOT NULL AND OLD."delayEtaAt" IS DISTINCT FROM NEW."delayEtaAt"
    AND NEW."kind" <> 'RETURN'
  )
  EXECUTE FUNCTION "webhook_stop_delayed"();
