-- v74 (3.24.2) — екипът е махнал отворилия от тикета (docs/TICKET_MOVE_PRIORITY_SPEC.md, М41).
--
-- Само добавяне. Завареният тикет остава с false → отворилият го вижда и след местене, както досега.
ALTER TABLE "tickets" ADD COLUMN "creatorRemoved" BOOLEAN NOT NULL DEFAULT false;
