-- Известието за нова версия на договора (условия т. 8.2; SPEC инв. 110) и доказателството за изпращането му
-- (т. 9.2): без връзка към фирмата, срокът тече от изтриването ѝ.

-- CreateTable
CREATE TABLE "ContractNotice" (
    "id" UUID NOT NULL,
    "version" TEXT NOT NULL,
    "previousVersion" TEXT,
    "effectiveOn" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,

    CONSTRAINT "ContractNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractNoticeDelivery" (
    "id" UUID NOT NULL,
    "noticeId" UUID NOT NULL,
    "companyRef" UUID NOT NULL,
    "companyName" TEXT NOT NULL,
    "userRef" UUID,
    "email" TEXT,
    "sentAt" TIMESTAMP(3),
    "error" TEXT,
    "purgeAt" TIMESTAMP(3),

    CONSTRAINT "ContractNoticeDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContractNotice_version_key" ON "ContractNotice"("version");

-- CreateIndex
CREATE INDEX "ContractNoticeDelivery_companyRef_idx" ON "ContractNoticeDelivery"("companyRef");

-- CreateIndex
CREATE INDEX "ContractNoticeDelivery_purgeAt_idx" ON "ContractNoticeDelivery"("purgeAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContractNoticeDelivery_noticeId_companyRef_userRef_key" ON "ContractNoticeDelivery"("noticeId", "companyRef", "userRef");

-- AddForeignKey
ALTER TABLE "ContractNoticeDelivery" ADD CONSTRAINT "ContractNoticeDelivery_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "ContractNotice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

