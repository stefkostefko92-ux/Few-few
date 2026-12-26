-- v62 (3.16.0) — AI се маха напълно (решение на собственика, 16.12.2026).
-- Двете настройки на AI отговорите се махат заедно със съдържанието си
-- (вкл./изкл. и собственият промпт на сървъра). Спецификация: docs/AI_REMOVAL_SPEC.md.
--
-- Необратимо. autodeploy.sh прави pg_dump преди миграцията. Откат към 3.15.2 —
-- рецептата е в CHANGELOG.md (3.16.0): pg_restore от дъмпа или празни колони.
ALTER TABLE "servers"
  DROP COLUMN IF EXISTS "aiRepliesEnabled",
  DROP COLUMN IF EXISTS "aiRepliesPrompt";
