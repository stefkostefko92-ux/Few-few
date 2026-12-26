-- Индекси на външните ключове без такъв: каскадата и SET NULL при триене не четат цялата таблица.
CREATE INDEX "Payment_planId_idx" ON "Payment"("planId");
CREATE INDEX "WorkAdjustment_driverId_idx" ON "WorkAdjustment"("driverId");
CREATE INDEX "TrasfertaCorrection_driverId_idx" ON "TrasfertaCorrection"("driverId");
