-- v73 (3.24.0) — /ticket move: тикет, преместен в друга категория (docs/TICKET_MOVE_PRIORITY_SPEC.md).
--
-- Само добавяне. Завареният тикет остава с NULL и празен списък → екипът му си е на формата или панела.
ALTER TABLE "tickets"
    ADD COLUMN "movedCategoryId" TEXT,
    ADD COLUMN "teamRoleIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
