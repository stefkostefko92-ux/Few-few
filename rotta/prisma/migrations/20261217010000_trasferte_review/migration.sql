-- Командировките (SPEC инв. 93), след прегледа: параметърът G1 по шофьор и датата на потвърждението на
-- информацията с командировките. Само добавяне.
ALTER TABLE "Driver" ADD COLUMN "payrollG1" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Driver" ADD COLUMN "trasferteInfoAt" TIMESTAMP(3);
