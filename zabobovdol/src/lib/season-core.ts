// Празничната украса на портала — чиста логика, без база и без React (тества се
// в season.test.ts). Сезонът се решава по софийско време: от 1 декември до
// 7 януари (Ивановден) включително. След това украсата изчезва сама — не е нужен
// деплой. Админът може да я включи или изключи изрично (/admin/nastroyki).

export type SeasonMode = "auto" | "on" | "off";
export type Season = "christmas";

export const SEASON_MODE_LABELS: Record<SeasonMode, string> = {
  auto: "Автоматично — от 1 декември до 7 януари",
  on: "Включена",
  off: "Изключена",
};

/** Стойността от настройките; всичко непознато е „Автоматично“. */
export function parseSeasonMode(v: unknown): SeasonMode {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  return s === "on" || s === "off" ? s : "auto";
}

const SOFIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Sofia",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

/** Датата в София (година, месец 1–12, ден) — сървърът може да е в UTC. */
export function sofiaDate(now: Date): { y: number; m: number; d: number } {
  const parts = Object.fromEntries(SOFIA.formatToParts(now).map((p) => [p.type, p.value]));
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day) };
}

export function inChristmasWindow(now: Date): boolean {
  const { m, d } = sofiaDate(now);
  return m === 12 || (m === 1 && d <= 7);
}

export function activeSeason(now: Date, mode: SeasonMode): Season | null {
  if (mode === "off") return null;
  if (mode === "on") return "christmas";
  return inChristmasWindow(now) ? "christmas" : null;
}

/** Пожеланието за деня: Коледа до 25.12, празници до 31.12, Нова година до 7.01. */
export function festiveGreeting(now: Date): string {
  const { y, m, d } = sofiaDate(now);
  if (m === 12) {
    const next = y + 1;
    return d <= 25
      ? `Весела Коледа и честита Нова ${next} година!`
      : `Весели празници и честита Нова ${next} година!`;
  }
  if (m === 1 && d <= 7) return `Честита Нова ${y} година!`;
  return "Весели празници!";
}
