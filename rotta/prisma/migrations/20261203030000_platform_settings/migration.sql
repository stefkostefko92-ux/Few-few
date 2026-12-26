-- Настройките на платформата от мастър панела (SPEC инв. 63).
CREATE TABLE "PlatformSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "secretEnc" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" UUID,

    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("key")
);

ALTER TABLE "PlatformSetting" ADD CONSTRAINT "PlatformSetting_key_check"
  CHECK ("key" IN ('smtp', 'opencage', 'osrm', 'firebase'));
