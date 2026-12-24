-- Падежът на фактурата на подизпълнителя не е преди датата ѝ (ревюто на М32, SPEC инв. 95).
ALTER TABLE "CarrierInvoice" ADD CONSTRAINT "CarrierInvoice_due_check" CHECK ("dueDate" >= "issueDate");
