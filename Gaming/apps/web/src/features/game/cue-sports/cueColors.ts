/**
 * Цветове без зависимости (три.js не се тегли): общи за 3D масата и за резервната
 * DOM маса — топките по правилата (WPA за пул, снукър) и турнирното сукно.
 */
import type { CueVariant } from "@aso/shared";

/** WPA цветове за 1..7 (същите — с ивица — за 9..15). */
const POOL_HUES = ["#f0b800", "#0d3f9e", "#c8161d", "#4a1d72", "#ee6410", "#0c6e3b", "#6c1426"];
const SNOOKER_HUES: Record<number, string> = {
  2: "#e9c20f",
  3: "#0f7a3c",
  4: "#6b3b1a",
  5: "#1450b4",
  6: "#e6819f",
  7: "#101113",
};
export const CUE_WHITE = "#f4f0e4";

export function ballColor(id: number, variant: CueVariant): string {
  if (id === 0) return CUE_WHITE;
  if (variant === "SNOOKER") {
    if (id >= 11 && id <= 25) return "#b3141a"; // червени
    return SNOOKER_HUES[id] ?? "#cccccc";
  }
  if (id === 8) return "#101113";
  const hue = id <= 7 ? id : id - 8; // 9..15 делят цветовете на 1..7 (ивици)
  return POOL_HUES[hue - 1] ?? "#cccccc";
}

export const isStripe = (id: number, variant: CueVariant): boolean => variant !== "SNOOKER" && id >= 9 && id <= 15;

/** Турнирни цветове на сукното (албедо в sRGB; светлината над масата ги издига). */
export const TOURNAMENT: Record<CueVariant, string> = {
  EIGHTBALL: "#1b6a55", // тъмно синьо-зелено, като Simonis 860 в зала
  NINEBALL: "#17657f", // турнирно синьо
  SNOOKER: "#1d6a33", // английско зелено
};

/** Сукното без екипирана козметика: турнирният цвят (a) и по-тъмният му край (b). */
export function defaultCloth(variant: CueVariant): { a: string; b: string } {
  const hex = TOURNAMENT[variant];
  const k = 0.55;
  const ch = (i: number): string =>
    Math.round(parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) * k)
      .toString(16)
      .padStart(2, "0");
  return { a: hex, b: `#${ch(0)}${ch(1)}${ch(2)}` };
}
