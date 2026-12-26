-- Чеклист преди тръгване (SPEC инв. 58).
-- CreateTable
CREATE TABLE "ChecklistTemplate" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChecklistTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChecklistItem" (
    "id" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "critical" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChecklistRun" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL,
    "issues" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChecklistRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChecklistAnswer" (
    "runId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "note" TEXT,

    CONSTRAINT "ChecklistAnswer_pkey" PRIMARY KEY ("runId","itemId")
);

-- CreateIndex
CREATE INDEX "ChecklistTemplate_companyId_active_idx" ON "ChecklistTemplate"("companyId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistItem_templateId_seq_key" ON "ChecklistItem"("templateId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistRun_tripId_key" ON "ChecklistRun"("tripId");

-- CreateIndex
CREATE INDEX "ChecklistRun_companyId_idx" ON "ChecklistRun"("companyId");

-- CreateIndex
CREATE INDEX "ChecklistRun_driverId_idx" ON "ChecklistRun"("driverId");

-- CreateIndex
CREATE INDEX "ChecklistRun_templateId_idx" ON "ChecklistRun"("templateId");

-- CreateIndex
CREATE INDEX "ChecklistAnswer_itemId_idx" ON "ChecklistAnswer"("itemId");

-- AddForeignKey
ALTER TABLE "ChecklistTemplate" ADD CONSTRAINT "ChecklistTemplate_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistRun" ADD CONSTRAINT "ChecklistRun_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistRun" ADD CONSTRAINT "ChecklistRun_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistRun" ADD CONSTRAINT "ChecklistRun_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistRun" ADD CONSTRAINT "ChecklistRun_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistAnswer" ADD CONSTRAINT "ChecklistAnswer_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ChecklistRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistAnswer" ADD CONSTRAINT "ChecklistAnswer_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ChecklistItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Ограниченията на входа и в базата (zod е първата линия).
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_text_check" CHECK (char_length("text") BETWEEN 1 AND 200);
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_seq_check" CHECK ("seq" BETWEEN 1 AND 40);
ALTER TABLE "ChecklistRun" ADD CONSTRAINT "ChecklistRun_issues_check" CHECK ("issues" >= 0);
ALTER TABLE "ChecklistAnswer" ADD CONSTRAINT "ChecklistAnswer_note_check" CHECK ("note" IS NULL OR char_length("note") <= 500);
