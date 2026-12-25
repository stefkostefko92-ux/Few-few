-- v72 (3.20.0) — временни роли (/tr, /trleft, таблото).
--
-- Ред = роля, която ТРЯБВА да падне на `expiresAt`. Щом падне, редът се трие. Discord ID-тата са без външен
-- ключ към users: членът на сървър почти никога не е влизал в таблото (както в member_role_snapshots).
CREATE TABLE "temp_roles" (
    "id" TEXT NOT NULL,
    "serverId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "grantedById" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "temp_roles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "temp_roles_serverId_userId_roleId_key" ON "temp_roles"("serverId", "userId", "roleId");
CREATE INDEX "temp_roles_expiresAt_idx" ON "temp_roles"("expiresAt");
CREATE INDEX "temp_roles_userId_idx" ON "temp_roles"("userId");
CREATE INDEX "temp_roles_grantedById_idx" ON "temp_roles"("grantedById");

ALTER TABLE "temp_roles" ADD CONSTRAINT "temp_roles_serverId_fkey"
    FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
