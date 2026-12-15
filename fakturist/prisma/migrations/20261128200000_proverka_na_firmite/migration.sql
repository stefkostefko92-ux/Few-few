-- Проверка на фирмите (SPEC 100–108; собственикът, 28.11.2026). Вече регистрираните остават, както са
-- (EXEMPT — колоната се добавя с тази стойност за съществуващите редове); после по подразбиране става
-- REQUIRED и всяко ново създаване на фирма носи статуса изрично.

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('REQUIRED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'EXEMPT');

-- CreateEnum
CREATE TYPE "VerificationRequestStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'NEEDS_MORE', 'REJECTED');

-- CreateEnum
CREATE TYPE "VerificationApplicant" AS ENUM ('REPRESENTATIVE', 'PROXY', 'FIRM');

-- CreateEnum
CREATE TYPE "VerificationSigning" AS ENUM ('QES', 'HANDWRITTEN');

-- CreateEnum
CREATE TYPE "VerificationRejectReason" AS ENUM ('FORGED', 'NOT_REPRESENTATIVE', 'WRONG_COMPANY', 'OTHER');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "verificationCode" TEXT,
ADD COLUMN     "verificationRemindedAt" TIMESTAMP(3),
ADD COLUMN     "verificationRequiredSince" TIMESTAMP(3),
ADD COLUMN     "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'EXEMPT';

-- CreateTable
CREATE TABLE "VerificationRequest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "submittedById" TEXT,
    "viaFirmId" TEXT,
    "mandateId" TEXT,
    "applicant" "VerificationApplicant" NOT NULL,
    "representativeName" TEXT NOT NULL,
    "signing" "VerificationSigning" NOT NULL,
    "status" "VerificationRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
    "vies" JSONB,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "decisionNote" TEXT,
    "rejectReason" "VerificationRejectReason",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationFile" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "content" BYTEA,
    "signature" JSONB,
    "codeFound" BOOLEAN,
    "deletedAt" TIMESTAMP(3),
    "deletedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationRejection" (
    "id" TEXT NOT NULL,
    "eik" TEXT NOT NULL,
    "reason" "VerificationRejectReason" NOT NULL,
    "rejectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationRejection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VerificationRequest_organizationId_createdAt_idx" ON "VerificationRequest"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "VerificationRequest_status_createdAt_idx" ON "VerificationRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "VerificationRequest_viaFirmId_idx" ON "VerificationRequest"("viaFirmId");

-- CreateIndex
CREATE INDEX "VerificationRequest_mandateId_idx" ON "VerificationRequest"("mandateId");

-- CreateIndex
CREATE INDEX "VerificationRequest_submittedById_idx" ON "VerificationRequest"("submittedById");

-- CreateIndex
CREATE INDEX "VerificationRequest_decidedById_idx" ON "VerificationRequest"("decidedById");

-- CreateIndex
CREATE INDEX "VerificationFile_requestId_idx" ON "VerificationFile"("requestId");

-- CreateIndex
CREATE INDEX "VerificationFile_organizationId_idx" ON "VerificationFile"("organizationId");

-- CreateIndex
CREATE INDEX "VerificationRejection_eik_idx" ON "VerificationRejection"("eik");

-- CreateIndex
CREATE INDEX "VerificationRejection_rejectedAt_idx" ON "VerificationRejection"("rejectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Organization_verificationCode_key" ON "Organization"("verificationCode");

-- AddForeignKey
ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_viaFirmId_fkey" FOREIGN KEY ("viaFirmId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_mandateId_fkey" FOREIGN KEY ("mandateId") REFERENCES "ClientMandate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationFile" ADD CONSTRAINT "VerificationFile_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "VerificationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Новите фирми — REQUIRED по подразбиране (съществуващите вече са EXEMPT от добавянето на колоната).
ALTER TABLE "Organization" ALTER COLUMN "verificationStatus" SET DEFAULT 'REQUIRED';

-- Една отворена (подадена) заявка на фирма — Prisma не описва частични индекси.
CREATE UNIQUE INDEX "VerificationRequest_one_submitted_per_org"
  ON "VerificationRequest" ("organizationId") WHERE "status" = 'SUBMITTED';
