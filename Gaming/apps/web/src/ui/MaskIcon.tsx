import type { CSSProperties } from "react";
import { cn } from "./cn";

/** Икони на интерфейса — PNG маски (растеризирани от векторния оригинал). */
const ICONS = Object.fromEntries(
  Object.entries(import.meta.glob<string>("./icons/*.png", { eager: true, import: "default" })).map(
    ([path, url]) => [path.slice("./icons/".length, -".png".length), url],
  ),
) as Record<string, string>;

export type IconName =
  | "lobby"
  | "rooms"
  | "shop"
  | "friends"
  | "leaderboard"
  | "admin"
  | "profile"
  | "shield"
  | "logout"
  | "chevron"
  | "menu"
  | "close"
  | "facebook";

/**
 * Иконата е в алфата на PNG-то, цветът е `currentColor` — следва текста и
 * темата като досегашните inline икони. Размерът идва от `className`.
 */
export function MaskIcon({
  name,
  className,
  style,
}: {
  name: IconName;
  className?: string;
  style?: CSSProperties;
}) {
  const url = `url("${ICONS[name] ?? ""}")`;
  return (
    <span
      aria-hidden
      data-icon={name}
      className={cn("inline-block shrink-0", className)}
      style={{
        backgroundColor: "currentColor",
        maskImage: url,
        WebkitMaskImage: url,
        maskSize: "contain",
        WebkitMaskSize: "contain",
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskPosition: "center",
        ...style,
      }}
    />
  );
}
