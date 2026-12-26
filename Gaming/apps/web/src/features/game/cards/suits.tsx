import type { CSSProperties, ReactElement } from "react";
import { cn } from "../../../ui";
import "./suits.css";

/** Семената са рендерирани (Blender Cycles, scripts/bake/cards): лакиран релеф за малките
 *  и шлифован камък в златен обков за асата. Картинките са в suits.css, защото
 *  четирицветното тесте (настройка за достъпност) ги сменя с атрибут на <html>. */
export type SuitChar = "S" | "H" | "D" | "C";

export const SUIT_COLOR: Record<SuitChar, string> = {
  S: "var(--suit-spade)",
  C: "var(--suit-club)",
  H: "var(--suit-heart)",
  D: "var(--suit-diamond)",
};

export const isRed = (s: SuitChar): boolean => s === "H" || s === "D";

/** Знак на мастта в квадрат `size`×`size` px.
 *  `flip` — обърнатото семе (долната половина на картата): отделен рендер, за да идва
 *  светлината пак отгоре; не се върти с CSS. */
export function SuitGlyph({
  suit,
  size,
  flip,
  jewel,
  className,
  style,
}: {
  suit: SuitChar;
  size: number | string;
  flip?: boolean;
  /** Големият знак (асо, коз): камък в обков вместо лакиран релеф. */
  jewel?: boolean;
  className?: string;
  style?: CSSProperties;
}): ReactElement {
  return (
    <span
      aria-hidden
      data-suit={suit}
      data-flip={flip ? "true" : undefined}
      className={cn("aso-suit", jewel && "aso-suit--jewel", className)}
      style={{ width: size, height: size, ...style }}
    />
  );
}
