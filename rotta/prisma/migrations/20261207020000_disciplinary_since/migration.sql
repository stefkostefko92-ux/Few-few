-- От кога важи дисциплинарната употреба (SPEC инв. 83): пробите отпреди нея не са годни (чл. 4, ал. 3 L. 300/1970).
ALTER TABLE "ComplianceProfile" ADD COLUMN "disciplinarySince" TIMESTAMP(3);

-- Заварен профил с обявена употреба: важи от последната промяна на профила.
UPDATE "ComplianceProfile" SET "disciplinarySince" = "updatedAt" WHERE "disciplinaryUse";

ALTER TABLE "ComplianceProfile"
  ADD CONSTRAINT "ComplianceProfile_disciplinary_since" CHECK ("disciplinaryUse" = ("disciplinarySince" IS NOT NULL));
