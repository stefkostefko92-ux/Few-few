-- Чатът офис ↔ шофьор (SPEC инв. 51–53): 90 дни, само текст.
-- CreateTable
CREATE TABLE "Message" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "fromDriver" BOOLEAN NOT NULL,
    "authorUserId" UUID,
    "authorDeviceId" UUID,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readByDriverAt" TIMESTAMP(3),
    "readByOfficeAt" TIMESTAMP(3),
    "purgeAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Message_companyId_driverId_createdAt_idx" ON "Message"("companyId", "driverId", "createdAt");

-- CreateIndex
CREATE INDEX "Message_driverId_createdAt_idx" ON "Message"("driverId", "createdAt");

-- CreateIndex
CREATE INDEX "Message_purgeAt_idx" ON "Message"("purgeAt");

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Само текст, 1–2000 знака (SPEC инв. 51).
ALTER TABLE "Message" ADD CONSTRAINT "Message_body_check" CHECK (char_length("body") BETWEEN 1 AND 2000);
