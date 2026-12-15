-- v60 — настройките на тикета живеят във ФОРМАТА (заявка на собственика, 15.12.2026).
-- docs/FORM_TICKET_SETTINGS_SPEC.md. Адитивна (expand): колоните на панела НЕ се трият —
-- ползват ги бутоните без форма. Заварените тикети остават с formId = NULL и продължават
-- с настройките на панела, с които са отворени.

ALTER TABLE "forms" ADD COLUMN "ticketSettings" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "tickets" ADD COLUMN "formId" TEXT;
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_formId_fkey"
  FOREIGN KEY ("formId") REFERENCES "forms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "tickets_formId_creatorId_status_idx" ON "tickets"("formId", "creatorId", "status");

-- Всяка форма на бутон взима настройките на панела си. Форма в няколко панела —
-- тези на НАЙ-СТАРИЯ (стабилно: createdAt, после id). Празното не се записва
-- (липсващ ключ = подразбирането в lib/ticketSettings.js). Една заявка: тестът
-- (integration/formTicketSettings) я пуска върху жива база между маркерите.
-- BEGIN COPY
UPDATE "forms" AS f
SET "ticketSettings" = s.settings
FROM (
  SELECT DISTINCT ON (b."formId") b."formId" AS form_id,
    jsonb_strip_nulls(jsonb_build_object(
      'supportRoleIds',            to_jsonb(p."supportRoleIds"),
      'observerRoleIds',           to_jsonb(p."observerRoleIds"),
      'pingMode',                  p."pingMode",
      'pingRoleIds',               to_jsonb(p."pingRoleIds"),
      'maxOpenPerUser',            p."maxOpenPerUser",
      'maxOpenPerUserPanel',       p."maxOpenPerUserPanel",
      'namingTemplate',            p."namingTemplate",
      'categoryOpenId',            COALESCE(NULLIF(p."categoryOpenId", ''), NULLIF(p."categoryId", '')),
      'categoryClosedId',          NULLIF(p."categoryClosedId", ''),
      'logChannelId',              NULLIF(p."logChannelId", ''),
      'transcriptChannelId',       NULLIF(p."transcriptChannelId", ''),
      'channelNamePrefix',         p."channelNamePrefix",
      'counterPadding',            p."counterPadding",
      'welcomeMessage',            NULLIF(p."welcomeMessage", ''),
      'welcomeEmbedColor',         p."welcomeEmbedColor",
      'closeAskEnabled',           p."closeAskEnabled",
      'closeAskMessage',           NULLIF(p."closeAskMessage", ''),
      'dmOnOpen',                  p."dmOnOpen",
      'dmOnOpenMessage',           NULLIF(p."dmOnOpenMessage", ''),
      'dmOnClose',                 p."dmOnClose",
      'dmOnCloseMessage',          NULLIF(p."dmOnCloseMessage", ''),
      'inactivityCloseHours',      p."inactivityCloseHours",
      'autoCloseOnLeave',          p."autoCloseOnLeave",
      'feedbackEnabled',           p."feedbackEnabled",
      'requireVerifiedRoleIds',    to_jsonb(p."requireVerifiedRoleIds"),
      'verificationDeniedMessage', NULLIF(p."verificationDeniedMessage", ''),
      'defaultPriority',           p."defaultPriority"::text,
      'slaFirstResponseMinutes',   p."slaFirstResponseMinutes",
      'slaResolutionMinutes',      p."slaResolutionMinutes"
    )) AS settings
  FROM "panel_buttons" AS b
  JOIN "panels" AS p ON p."id" = b."panelId"
  -- Само форма от сървъра на панела: стар бутон към чужда форма (отпреди F6 в
  -- routes/panels.js) не бива да изнесе настройките на един сървър в друг.
  JOIN "forms" AS fx ON fx."id" = b."formId" AND fx."serverId" = p."serverId"
  WHERE b."formId" IS NOT NULL
  ORDER BY b."formId", p."createdAt" ASC, p."id" ASC
) AS s
WHERE f."id" = s.form_id
-- END COPY
;
