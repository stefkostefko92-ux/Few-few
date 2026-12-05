-- Доставките на шофьора за месеца и проверката от офиса (SPEC инв. 78).

-- DropIndex
DROP INDEX "Stop_companyId_idx";

-- AlterTable
ALTER TABLE "Stop" ADD COLUMN     "deliveryCheckId" UUID;

-- CreateTable
CREATE TABLE "DeliveryCheck" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveries" INTEGER NOT NULL,
    "checkedById" UUID,

    CONSTRAINT "DeliveryCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeliveryCheck_companyId_driverId_checkedAt_idx" ON "DeliveryCheck"("companyId", "driverId", "checkedAt");

-- CreateIndex
CREATE INDEX "DeliveryCheck_driverId_idx" ON "DeliveryCheck"("driverId");

-- CreateIndex
CREATE INDEX "Stop_companyId_completedAt_idx" ON "Stop"("companyId", "completedAt");

-- CreateIndex
CREATE INDEX "Stop_deliveryCheckId_idx" ON "Stop"("deliveryCheckId");

-- AddForeignKey
ALTER TABLE "Stop" ADD CONSTRAINT "Stop_deliveryCheckId_fkey" FOREIGN KEY ("deliveryCheckId") REFERENCES "DeliveryCheck"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryCheck" ADD CONSTRAINT "DeliveryCheck_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryCheck" ADD CONSTRAINT "DeliveryCheck_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Проверката е само за добавяне, като одита: никакъв UPDATE; DELETE само при изтриването на точно тази фирма
-- (`rotta.erase_company`, локално в транзакцията й).
CREATE OR REPLACE FUNCTION rotta_delivery_check_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND coalesce(current_setting('rotta.erase_company', true), '') = OLD."companyId"::text THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'DeliveryCheck е само за добавяне' USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "DeliveryCheck_append_only"
  BEFORE UPDATE OR DELETE ON "DeliveryCheck"
  FOR EACH ROW EXECUTE FUNCTION rotta_delivery_check_append_only();
