-- Фактурите към SdI и получените през Invoicetronic с ключа на фирмата (SPEC инв. 106): модулът SDI,
-- ключът (шифрован), опитите за изпращане и списъкът на получените фактури (без файла).

-- CreateEnum
CREATE TYPE "SdiMode" AS ENUM ('LIVE', 'TEST');

-- CreateEnum
CREATE TYPE "SdiStatus" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'NOT_DELIVERABLE', 'REJECTED', 'INVALID', 'FAILED', 'DUPLICATE');

-- AlterEnum
ALTER TYPE "AppModule" ADD VALUE 'SDI';

-- AlterEnum
ALTER TYPE "AcceptanceSubject" ADD VALUE 'SDI';

-- CreateTable
CREATE TABLE "SdiAccount" (
    "companyId" UUID NOT NULL,
    "keyEnc" TEXT NOT NULL,
    "mode" "SdiMode" NOT NULL,
    "keyLast4" TEXT NOT NULL,
    "setById" UUID,
    "setAt" TIMESTAMP(3) NOT NULL,
    "inboxSyncedTo" TIMESTAMP(3),

    CONSTRAINT "SdiAccount_pkey" PRIMARY KEY ("companyId")
);

-- CreateTable
CREATE TABLE "SdiSubmission" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "attempt" INTEGER NOT NULL,
    "mode" "SdiMode" NOT NULL,
    "fileName" TEXT NOT NULL,
    "progressivo" TEXT NOT NULL,
    "xml" TEXT NOT NULL,
    "xmlSha256" TEXT NOT NULL,
    "status" "SdiStatus" NOT NULL DEFAULT 'QUEUED',
    "remoteId" INTEGER,
    "identifier" TEXT,
    "sdiState" TEXT,
    "errors" JSONB,
    "error" TEXT,
    "tries" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "outcomeAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SdiSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SdiInbox" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "mode" "SdiMode" NOT NULL,
    "remoteId" INTEGER NOT NULL,
    "identifier" TEXT,
    "fileName" TEXT,
    "supplierVat" TEXT,
    "supplierName" TEXT,
    "documents" JSONB NOT NULL,
    "dateSent" TIMESTAMP(3),
    "downloadedAt" TIMESTAMP(3),
    "downloadedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purgeAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SdiInbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SdiSubmission_status_nextAttemptAt_idx" ON "SdiSubmission"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "SdiSubmission_companyId_idx" ON "SdiSubmission"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "SdiSubmission_invoiceId_attempt_key" ON "SdiSubmission"("invoiceId", "attempt");

-- CreateIndex
CREATE UNIQUE INDEX "SdiSubmission_companyId_fileName_key" ON "SdiSubmission"("companyId", "fileName");

-- CreateIndex
CREATE INDEX "SdiInbox_companyId_dateSent_idx" ON "SdiInbox"("companyId", "dateSent");

-- CreateIndex
CREATE UNIQUE INDEX "SdiInbox_companyId_mode_remoteId_key" ON "SdiInbox"("companyId", "mode", "remoteId");

-- CreateIndex
CREATE INDEX "SdiInbox_purgeAt_idx" ON "SdiInbox"("purgeAt");

-- AddForeignKey
ALTER TABLE "SdiAccount" ADD CONSTRAINT "SdiAccount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SdiSubmission" ADD CONSTRAINT "SdiSubmission_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SdiSubmission" ADD CONSTRAINT "SdiSubmission_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SdiInbox" ADD CONSTRAINT "SdiInbox_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

