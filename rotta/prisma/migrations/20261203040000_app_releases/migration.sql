-- Изданията на приложението от мастър панела (SPEC инв. 64).
CREATE TABLE "AppRelease" (
    "id" UUID NOT NULL,
    "versionCode" INTEGER NOT NULL,
    "versionName" TEXT NOT NULL,
    "minSupported" INTEGER NOT NULL,
    "file" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "AppRelease_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AppRelease_versionCode_key" ON "AppRelease"("versionCode");

ALTER TABLE "AppRelease" ADD CONSTRAINT "AppRelease_version_check"
  CHECK ("versionCode" > 0 AND "minSupported" > 0 AND "minSupported" <= "versionCode");
-- Публикувано е най-много едно издание.
CREATE UNIQUE INDEX "AppRelease_one_active" ON "AppRelease"("active") WHERE "active";
