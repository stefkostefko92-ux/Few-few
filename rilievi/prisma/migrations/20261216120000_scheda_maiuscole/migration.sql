-- „Solo lettere maiuscole“ на картата (собственикът, 16 декември 2026 — „дай възможност при създаване на scheda
-- най-отгоре с чекбокс да може да се избере да се пише само с главни букви“; src/schede/maiuscole.ts).
-- Само добавя: досегашните карти остават без отметката, написаното не се пипа.
ALTER TABLE "Scheda" ADD COLUMN "maiuscole" BOOLEAN NOT NULL DEFAULT false;
