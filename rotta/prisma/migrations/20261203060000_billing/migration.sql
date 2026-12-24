-- Абонаменти през Revolut (SPEC инв. 66): настройката, плановете, плащанията, известията, споровете.
-- CreateEnum
CREATE TYPE "RevolutEnv" AS ENUM ('SANDBOX', 'PRODUCTION');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'CANCELLED', 'EXPIRED', 'TO_REVIEW', 'REFUNDED');

-- CreateEnum
CREATE TYPE "VatRegime" AS ENUM ('REVERSE_CHARGE', 'BG_VAT');

-- CreateTable
CREATE TABLE "PaymentConfig" (
    "id" TEXT NOT NULL DEFAULT 'revolut',
    "environment" "RevolutEnv" NOT NULL DEFAULT 'SANDBOX',
    "active" BOOLEAN NOT NULL DEFAULT false,
    "keyEnc" TEXT,
    "webhookId" TEXT,
    "webhookSecretEnc" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" UUID,

    CONSTRAINT "PaymentConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionPlan" (
    "id" UUID NOT NULL,
    "maxDrivers" INTEGER,
    "months" INTEGER NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "companyId" UUID,
    "companyName" TEXT NOT NULL,
    "planId" UUID,
    "maxDrivers" INTEGER,
    "months" INTEGER NOT NULL,
    "netCents" INTEGER NOT NULL,
    "vatCents" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "vatRegime" "VatRegime" NOT NULL,
    "vatNumber" TEXT NOT NULL,
    "billingName" TEXT NOT NULL,
    "billingAddress" TEXT NOT NULL,
    "viesName" TEXT,
    "viesAddress" TEXT,
    "viesRequestId" TEXT,
    "viesCheckedAt" TIMESTAMP(3),
    "environment" "RevolutEnv" NOT NULL,
    "revolutOrderId" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "reviewReason" TEXT,
    "periodFrom" TIMESTAMP(3),
    "periodTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,
    "completedAt" TIMESTAMP(3),
    "invoiceNumber" TEXT,
    "invoiceDate" TIMESTAMP(3),
    "invoicedAt" TIMESTAMP(3),
    "refundedAt" TIMESTAMP(3),

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentEvent" (
    "id" BIGSERIAL NOT NULL,
    "event" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dispute" (
    "id" UUID NOT NULL,
    "revolutDisputeId" TEXT NOT NULL,
    "paymentId" UUID,
    "state" TEXT NOT NULL,
    "reason" TEXT,
    "amountCents" INTEGER,
    "dueAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Dispute_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Payment_revolutOrderId_key" ON "Payment"("revolutOrderId");

-- CreateIndex
CREATE INDEX "Payment_companyId_createdAt_idx" ON "Payment"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "Payment_status_createdAt_idx" ON "Payment"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentEvent_event_orderId_key" ON "PaymentEvent"("event", "orderId");

-- CreateIndex
CREATE UNIQUE INDEX "Dispute_revolutDisputeId_key" ON "Dispute"("revolutDisputeId");

-- CreateIndex
CREATE INDEX "Dispute_paymentId_idx" ON "Dispute"("paymentId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Парите — цели центове; сборът е смятан на сървъра и не се разминава (SPEC инв. 66).
ALTER TABLE "SubscriptionPlan" ADD CONSTRAINT "SubscriptionPlan_check"
  CHECK ("months" BETWEEN 1 AND 36 AND "priceCents" BETWEEN 100 AND 10000000
         AND ("maxDrivers" IS NULL OR "maxDrivers" >= 1));
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_amounts_check"
  CHECK ("netCents" >= 0 AND "vatCents" >= 0 AND "totalCents" = "netCents" + "vatCents"
         AND "months" BETWEEN 1 AND 36);
ALTER TABLE "PaymentConfig" ADD CONSTRAINT "PaymentConfig_singleton_check" CHECK ("id" = 'revolut');
