-- Тахографът: файловете от картата и дейностите (SPEC инв. 69).
-- CreateEnum
CREATE TYPE "TachoKind" AS ENUM ('DRIVING', 'WORK', 'AVAILABLE', 'REST', 'UNKNOWN');

-- AlterTable
ALTER TABLE "Driver" ADD COLUMN     "tachoCardNumber" TEXT;

-- CreateTable
CREATE TABLE "TachoFile" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "cardNumber" TEXT,
    "generation" INTEGER NOT NULL,
    "downloadedAt" TIMESTAMP(3) NOT NULL,
    "periodFrom" TIMESTAMP(3),
    "periodTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,
    "purgeAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TachoFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TachoActivity" (
    "id" BIGSERIAL NOT NULL,
    "companyId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "start" TIMESTAMP(3) NOT NULL,
    "end" TIMESTAMP(3) NOT NULL,
    "kind" "TachoKind" NOT NULL,
    "crew" BOOLEAN NOT NULL DEFAULT false,
    "purgeAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TachoActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TachoFile_driverId_createdAt_idx" ON "TachoFile"("driverId", "createdAt");

-- CreateIndex
CREATE INDEX "TachoFile_purgeAt_idx" ON "TachoFile"("purgeAt");

-- CreateIndex
CREATE UNIQUE INDEX "TachoFile_companyId_sha256_key" ON "TachoFile"("companyId", "sha256");

-- CreateIndex
CREATE INDEX "TachoActivity_companyId_driverId_start_idx" ON "TachoActivity"("companyId", "driverId", "start");

-- CreateIndex
CREATE INDEX "TachoActivity_purgeAt_idx" ON "TachoActivity"("purgeAt");

-- CreateIndex
CREATE UNIQUE INDEX "TachoActivity_driverId_start_key" ON "TachoActivity"("driverId", "start");

-- AddForeignKey
ALTER TABLE "TachoFile" ADD CONSTRAINT "TachoFile_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TachoFile" ADD CONSTRAINT "TachoFile_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TachoActivity" ADD CONSTRAINT "TachoActivity_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "TachoActivity" ADD CONSTRAINT "TachoActivity_span_check" CHECK ("end" > "start");
ALTER TABLE "TachoFile" ADD CONSTRAINT "TachoFile_size_check" CHECK ("sizeBytes" BETWEEN 1 AND 2097152);
