// backend/src/lib/serverSettingsSchema.js
// Валидация на настройките за влизане на нов член (PATCH /api/servers/:id): автоматични
// роли и текстове за посрещане. Преди това списъкът с роли и текстовете се
// записваха както дойдат: дълъг списък значеше десетки REST заявки при ВСЯКО
// влизане през общия бот, а текст над лимита на Discord правеше посрещането
// да изчезне тихо (З8).
import { z } from "zod/v3";

const SNOWFLAKE = /^\d{17,20}$/;
export const MAX_AUTOROLES = 20;
export const MAX_WELCOME_TEXT = 2000;

const roleList = z.array(z.string().regex(SNOWFLAKE, "invalid role id")).max(MAX_AUTOROLES).nullable().optional();
const text = z.string().max(MAX_WELCOME_TEXT).nullable().optional();
// „#rrggbb“ (или без #); празно = подразбиращият се цвят.
const color = z.union([z.literal(""), z.string().regex(/^#?[0-9a-fA-F]{6}$/, "invalid hex color")]).nullable().optional();

// Канал: Discord ID или празно (изчистване). Преди всеки текст се записваше, а обект даваше 500 (3.22.1).
const channel = z.union([z.literal(""), z.string().regex(SNOWFLAKE, "invalid channel id")]).nullable().optional();

export const memberJoinSettingsSchema = z.object({
  logChannelId: channel,
  archiveChannelId: channel,
  welcomerChannelId: channel,
  eventLogChannelId: channel,
  autoroleIds: roleList,
  autoroleBotIds: roleList,
  welcomerMessage: text,
  welcomerDmMessage: text,
  welcomerEmbedColor: color,
});

/** Същите канали от админ конзолата, където се пишат на ръка → интервалите отпадат (3.22.1). */
const typed = z.preprocess((v) => (typeof v === "string" ? v.trim() : v), channel);
export const adminChannelsSchema = z.object({ logChannelId: typed, archiveChannelId: typed });
