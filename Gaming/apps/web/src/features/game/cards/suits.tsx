import type { CSSProperties, ReactElement } from "react";
import suitS from "./img/suit-S.png";
import suitH from "./img/suit-H.png";
import suitD from "./img/suit-D.png";
import suitC from "./img/suit-C.png";

/** Масти като растерни маски (PNG, растеризирани от векторния оригинал):
 *  формата е в алфата, цветът идва от `color` — така четирите цвята на
 *  тестето (настройка за достъпност) важат без нови картинки. */
export type SuitChar = "S" | "H" | "D" | "C";

export const SUIT_COLOR: Record<SuitChar, string> = {
  S: "var(--suit-spade)",
  C: "var(--suit-club)",
  H: "var(--suit-heart)",
  D: "var(--suit-diamond)",
};

export const SUIT_MASK: Record<SuitChar, string> = { S: suitS, H: suitH, D: suitD, C: suitC };

export const isRed = (s: SuitChar): boolean => s === "H" || s === "D";

/** Стил за елемент, оцветен през PNG маска (формата — алфата на картинката). */
export function maskStyle(src: string, color: string): CSSProperties {
  const url = `url("${src}")`;
  return {
    display: "inline-block",
    backgroundColor: color,
    maskImage: url,
    WebkitMaskImage: url,
    maskSize: "contain",
    WebkitMaskSize: "contain",
    maskRepeat: "no-repeat",
    WebkitMaskRepeat: "no-repeat",
    maskPosition: "center",
    WebkitMaskPosition: "center",
  };
}

/** Знак на мастта в квадрат `size`×`size` px. */
export function SuitGlyph({
  suit,
  size = 100,
  color,
}: {
  suit: SuitChar;
  size?: number;
  color?: string;
}): ReactElement {
  return (
    <span
      aria-hidden
      data-suit={suit}
      style={{
        ...maskStyle(SUIT_MASK[suit], color ?? SUIT_COLOR[suit]),
        width: size,
        height: size,
        flex: "none",
      }}
    />
  );
}
