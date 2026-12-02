-- Ключът за публичното API на гестионала (ERP Ascensori, етап 3 — път B): шифрован + началото му за показване.
-- Само добавя.
ALTER TABLE "Azienda" ADD COLUMN "chiaveGestionaleEnc" TEXT,
ADD COLUMN "chiaveGestionalePrefisso" VARCHAR(24);

-- Двете са заедно или нито едно: ключ без начало не може да се покаже, начало без ключ лъже, че има връзка.
ALTER TABLE "Azienda" ADD CONSTRAINT "Azienda_chiaveGestionale_check"
  CHECK (("chiaveGestionaleEnc" IS NULL) = ("chiaveGestionalePrefisso" IS NULL));
