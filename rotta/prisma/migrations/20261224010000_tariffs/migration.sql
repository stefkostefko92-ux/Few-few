-- Тарифите на фирмата (SPEC инв. 98): листинг (общ или за клиент), правила по ред и надбавки по изискване на
-- мястото. Сумите са цели евроцентове 0…5 000 000 (като centsSchema); датите не вървят назад.

-- CreateTable
CREATE TABLE "Tariff" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "customerId" UUID,
    "name" TEXT NOT NULL,
    "validFrom" DATE NOT NULL,
    "validTo" DATE,
    "minCents" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tariff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TariffRule" (
    "id" UUID NOT NULL,
    "tariffId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "fromCountry" TEXT,
    "fromProvince" TEXT,
    "toCountry" TEXT,
    "toProvince" TEXT,
    "maxKm" INTEGER,
    "maxKg" INTEGER,
    "fixedCents" INTEGER NOT NULL DEFAULT 0,
    "perKmCents" INTEGER NOT NULL DEFAULT 0,
    "perQuintalCents" INTEGER NOT NULL DEFAULT 0,
    "perExtraStopCents" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TariffRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TariffSurcharge" (
    "id" UUID NOT NULL,
    "tariffId" UUID NOT NULL,
    "need" "StopNeed" NOT NULL,
    "cents" INTEGER NOT NULL,

    CONSTRAINT "TariffSurcharge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Tariff_companyId_customerId_validFrom_idx" ON "Tariff"("companyId", "customerId", "validFrom");

-- CreateIndex
CREATE INDEX "Tariff_customerId_idx" ON "Tariff"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "TariffRule_tariffId_seq_key" ON "TariffRule"("tariffId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "TariffSurcharge_tariffId_need_key" ON "TariffSurcharge"("tariffId", "need");

-- AddForeignKey
ALTER TABLE "Tariff" ADD CONSTRAINT "Tariff_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tariff" ADD CONSTRAINT "Tariff_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TariffRule" ADD CONSTRAINT "TariffRule_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "Tariff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TariffSurcharge" ADD CONSTRAINT "TariffSurcharge_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "Tariff"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Проверки (SPEC инв. 98): пари в границите на centsSchema, ленти от 1, сигли и държави по 2 главни букви,
-- провинция само за Италия.
ALTER TABLE "Tariff" ADD CONSTRAINT "Tariff_dates_check" CHECK ("validTo" IS NULL OR "validTo" >= "validFrom");
ALTER TABLE "Tariff" ADD CONSTRAINT "Tariff_min_check" CHECK ("minCents" IS NULL OR "minCents" BETWEEN 0 AND 5000000);
ALTER TABLE "Tariff" ADD CONSTRAINT "Tariff_name_check" CHECK (char_length("name") BETWEEN 1 AND 100);
ALTER TABLE "TariffRule" ADD CONSTRAINT "TariffRule_seq_check" CHECK ("seq" BETWEEN 1 AND 100);
ALTER TABLE "TariffRule" ADD CONSTRAINT "TariffRule_cents_check" CHECK (
  "fixedCents" BETWEEN 0 AND 5000000 AND "perKmCents" BETWEEN 0 AND 5000000
  AND "perQuintalCents" BETWEEN 0 AND 5000000 AND "perExtraStopCents" BETWEEN 0 AND 5000000);
ALTER TABLE "TariffRule" ADD CONSTRAINT "TariffRule_bands_check" CHECK (
  ("maxKm" IS NULL OR "maxKm" BETWEEN 1 AND 100000) AND ("maxKg" IS NULL OR "maxKg" BETWEEN 1 AND 100000));
ALTER TABLE "TariffRule" ADD CONSTRAINT "TariffRule_place_check" CHECK (
  ("fromCountry" IS NULL OR "fromCountry" ~ '^[A-Z]{2}$') AND ("toCountry" IS NULL OR "toCountry" ~ '^[A-Z]{2}$')
  AND ("fromProvince" IS NULL OR ("fromProvince" ~ '^[A-Z]{2}$' AND COALESCE("fromCountry", 'IT') = 'IT'))
  AND ("toProvince" IS NULL OR ("toProvince" ~ '^[A-Z]{2}$' AND COALESCE("toCountry", 'IT') = 'IT')));
ALTER TABLE "TariffSurcharge" ADD CONSTRAINT "TariffSurcharge_cents_check" CHECK ("cents" BETWEEN 0 AND 5000000);
