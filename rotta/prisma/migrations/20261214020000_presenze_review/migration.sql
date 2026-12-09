-- Presenze след правния одит (SPEC инв. 91): информацията за шофьора по фирма и часовете при друг работодател.

-- AlterTable
ALTER TABLE "PayrollConfig" ADD COLUMN "infoContact" TEXT,
ADD COLUMN "infoDpo" TEXT,
ADD COLUMN "infoConsultant" TEXT,
ADD COLUMN "infoNoticeUrl" TEXT,
ADD COLUMN "attendanceDisciplinary" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "attendanceDisciplinarySince" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "OtherEmployerWeek" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "monday" DATE NOT NULL,
    "minutes" INTEGER NOT NULL,
    "deviceId" UUID,
    "reportedAt" TIMESTAMP(3) NOT NULL,
    "purgeAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OtherEmployerWeek_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OtherEmployerWeek_minutes_check" CHECK ("minutes" BETWEEN 0 AND 4200),
    CONSTRAINT "OtherEmployerWeek_monday_check" CHECK (EXTRACT(ISODOW FROM "monday") = 1)
);

-- CreateIndex
CREATE UNIQUE INDEX "OtherEmployerWeek_driverId_monday_key" ON "OtherEmployerWeek"("driverId", "monday");

-- CreateIndex
CREATE INDEX "OtherEmployerWeek_companyId_driverId_monday_idx" ON "OtherEmployerWeek"("companyId", "driverId", "monday");

-- CreateIndex
CREATE INDEX "OtherEmployerWeek_purgeAt_idx" ON "OtherEmployerWeek"("purgeAt");

-- AddForeignKey
ALTER TABLE "OtherEmployerWeek" ADD CONSTRAINT "OtherEmployerWeek_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OtherEmployerWeek" ADD CONSTRAINT "OtherEmployerWeek_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Ограниченията на текстовите полета на информацията.
ALTER TABLE "PayrollConfig" ADD CONSTRAINT "PayrollConfig_info_len_check" CHECK (
    char_length(coalesce("infoContact", '')) <= 200 AND char_length(coalesce("infoDpo", '')) <= 200
    AND char_length(coalesce("infoConsultant", '')) <= 200 AND char_length(coalesce("infoNoticeUrl", '')) <= 500
);

-- Дисциплинарната употреба има дата, когато е включена, и няма, когато е изключена.
ALTER TABLE "PayrollConfig" ADD CONSTRAINT "PayrollConfig_disciplinary_since_check" CHECK (
    "attendanceDisciplinary" = ("attendanceDisciplinarySince" IS NOT NULL)
);
