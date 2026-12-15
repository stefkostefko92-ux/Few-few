import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { SETTING_KEYS } from "@/lib/settings";
import { activeSeason, parseSeasonMode, type Season, type SeasonMode } from "@/lib/season-core";

// Режимът на празничната украса от админ панела. Без база (билд, срив) —
// „Автоматично“: украсата следва календара и пак изчезва сама след 7 януари.
export async function getSeasonMode(): Promise<SeasonMode> {
  try {
    const row = await prisma.siteSetting.findUnique({ where: { key: SETTING_KEYS.seasonalTheme } });
    return parseSeasonMode(row?.value);
  } catch {
    return "auto";
  }
}

/** Сезонът за тази заявка — едно четене на страница (layout, хедър, герой, футър). */
export const getSeason = cache(async (): Promise<Season | null> => activeSeason(new Date(), await getSeasonMode()));
