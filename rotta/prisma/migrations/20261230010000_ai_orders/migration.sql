-- Commesse da documenti (SPEC инв. 108): модулът AI_ORDERS и приемането му. Нищо от документите не се пази —
-- нова таблица няма.

-- AlterEnum
ALTER TYPE "AppModule" ADD VALUE 'AI_ORDERS';

-- AlterEnum
ALTER TYPE "AcceptanceSubject" ADD VALUE 'AI_ORDERS';

-- Настройката на Vertex AI от мастър панела (SPEC инв. 63, 108).
ALTER TABLE "PlatformSetting" DROP CONSTRAINT "PlatformSetting_key_check";
ALTER TABLE "PlatformSetting" ADD CONSTRAINT "PlatformSetting_key_check"
  CHECK ("key" IN ('smtp', 'opencage', 'osrm', 'firebase', 'vertex'));
