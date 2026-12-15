-- Ред от чернова не може да се премести към издадена фактура (ревюто от 02.12.2026): тригерът гледа и
-- NEW."invoiceId", не само OLD.
CREATE OR REPLACE FUNCTION rotta_invoice_line_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Invoice" i WHERE i."id" = OLD."invoiceId" AND i."status" = 'ISSUED')
     AND EXISTS (SELECT 1 FROM "Company" WHERE "id" = OLD."companyId") THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'lines of issued invoice % are immutable', OLD."invoiceId" USING ERRCODE = 'P0001';
    END IF;
    IF (NEW."invoiceId", NEW."seq", NEW."description", NEW."quantity", NEW."unitPriceCents", NEW."regime",
        NEW."vatRate", NEW."natura", NEW."legalRef")
       IS DISTINCT FROM
       (OLD."invoiceId", OLD."seq", OLD."description", OLD."quantity", OLD."unitPriceCents", OLD."regime",
        OLD."vatRate", OLD."natura", OLD."legalRef") THEN
      RAISE EXCEPTION 'lines of issued invoice % are immutable', OLD."invoiceId" USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."invoiceId" IS DISTINCT FROM OLD."invoiceId"
     AND EXISTS (SELECT 1 FROM "Invoice" i WHERE i."id" = NEW."invoiceId" AND i."status" = 'ISSUED') THEN
    RAISE EXCEPTION 'lines of issued invoice % are immutable', NEW."invoiceId" USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
