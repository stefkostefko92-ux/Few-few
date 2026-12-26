-- Порталът на възложителя (SPEC инв. 73).
-- CreateTable
CREATE TABLE "CustomerPortalLink" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "CustomerPortalLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CustomerPortalLink_tokenHash_key" ON "CustomerPortalLink"("tokenHash");

-- CreateIndex
CREATE INDEX "CustomerPortalLink_companyId_idx" ON "CustomerPortalLink"("companyId");

-- CreateIndex
CREATE INDEX "CustomerPortalLink_customerId_idx" ON "CustomerPortalLink"("customerId");

-- AddForeignKey
ALTER TABLE "CustomerPortalLink" ADD CONSTRAINT "CustomerPortalLink_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPortalLink" ADD CONSTRAINT "CustomerPortalLink_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Най-много един активен линк на клиент.
CREATE UNIQUE INDEX "CustomerPortalLink_active_key" ON "CustomerPortalLink"("customerId") WHERE "revokedAt" IS NULL;
