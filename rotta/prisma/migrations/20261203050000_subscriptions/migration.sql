-- Фирми от мастър панела: проба, платено до, лимит на шофьорите, покана за собственика (SPEC инв. 65).
ALTER TABLE "Company" ADD COLUMN "trialUntil" TIMESTAMP(3),
ADD COLUMN "paidUntil" TIMESTAMP(3),
ADD COLUMN "maxDrivers" INTEGER;
ALTER TABLE "Company" ADD CONSTRAINT "Company_maxDrivers_check" CHECK ("maxDrivers" IS NULL OR "maxDrivers" >= 1);

CREATE TABLE "OwnerInvite" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,

    CONSTRAINT "OwnerInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OwnerInvite_tokenHash_key" ON "OwnerInvite"("tokenHash");
CREATE INDEX "OwnerInvite_companyId_idx" ON "OwnerInvite"("companyId");
CREATE INDEX "OwnerInvite_userId_idx" ON "OwnerInvite"("userId");

ALTER TABLE "OwnerInvite" ADD CONSTRAINT "OwnerInvite_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
