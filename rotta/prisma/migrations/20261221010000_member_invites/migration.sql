-- Покани към съществуващ акаунт: членство само със съгласие (SPEC инв. 44, прегледът за сигурност 05.12.2026).
CREATE TABLE "MemberInvite" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "name" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemberInvite_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MemberInvite_userId_idx" ON "MemberInvite"("userId");
CREATE INDEX "MemberInvite_expiresAt_idx" ON "MemberInvite"("expiresAt");
CREATE UNIQUE INDEX "MemberInvite_companyId_userId_key" ON "MemberInvite"("companyId", "userId");

ALTER TABLE "MemberInvite" ADD CONSTRAINT "MemberInvite_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MemberInvite" ADD CONSTRAINT "MemberInvite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
