-- Диагностиката на push (SPEC инв. 87): само добавя колони с NULL — безопасно за заварените данни.
ALTER TABLE "Device" ADD COLUMN "pushOkAt" TIMESTAMP(3),
ADD COLUMN "pushFailedAt" TIMESTAMP(3),
ADD COLUMN "pushError" TEXT;

-- Кодът на грешката е кратък (главни букви, цифри, „_“), никога идентификатор или текст от телефона.
ALTER TABLE "Device" ADD CONSTRAINT "Device_pushError_check"
  CHECK ("pushError" IS NULL OR "pushError" ~ '^[A-Z0-9_]{1,40}$');
