import { memo } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { isGameKey } from "@aso/shared";
import { cn } from "../../../ui";
import { useEquippedCosmetic } from "../../shop/useEquippedCosmetic";
import { maskStyle, SuitGlyph, SUIT_COLOR, type SuitChar } from "./suits";
import { PIP_LAYOUTS, RANK_LABEL } from "./pips";

/** Фигурите K/Q/J по масти — PNG маски (Vite ги хешира и зарежда при нужда). */
const COURT_MASK: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob<string>("./img/court-*.png", { eager: true, import: "default" })).map(
    ([path, url]) => [path.slice("./img/court-".length, -".png".length), url],
  ),
);

export interface PlayingCardProps {
  /** Card id like "AS", "TH", "9D"; "?" for face-down. */
  card: string;
  size?: "sm" | "md" | "lg";
  selected?: boolean;
  dimmed?: boolean;
  onClick?: () => void;
  /** Stay a <button> (disabled while there is no onClick) — for cards whose
   *  playability flips every turn. Switching between <div> and <button>
   *  remounted the card and replayed its deal-in hop at every turn change. */
  interactive?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

const SIZES = {
  sm: { w: 60, h: 84 },
  md: { w: 88, h: 124 },
  lg: { w: 120, h: 168 },
} as const;

/** Corner index: rank over a small suit glyph (drawn twice, rotated). */
function CornerIndex({ rank, suit, color, glyph }: { rank: string; suit: SuitChar; color: string; glyph: number }) {
  const label = RANK_LABEL[rank] ?? rank;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 0.78 }}>
      <span
        style={{
          color,
          fontWeight: 800,
          fontFamily: "var(--font-body)",
          fontSize: label.length > 1 ? "0.82em" : "1em",
          letterSpacing: label.length > 1 ? "-0.05em" : 0,
        }}
      >
        {label}
      </span>
      <SuitGlyph suit={suit} size={glyph} color={color} />
    </div>
  );
}

/**
 * A premium playing card rendered as DOM + raster masks (suits, classic pip
 * layouts, ornate court/ace treatment, brass-patterned back). Built to scale
 * cleanly and animate via transforms (GSAP) without re-rendering React.
 */
export const PlayingCard = memo(function PlayingCard({
  card,
  size = "md",
  selected,
  dimmed,
  onClick,
  interactive,
  className,
  style,
}: PlayingCardProps) {
  const { t } = useTranslation();
  const { w, h } = SIZES[size];
  const cornerGlyph = size === "lg" ? 15 : size === "md" ? 11 : 8;
  const { game } = useParams<{ game: string }>();
  const key = game?.toUpperCase();
  const cardBack = useEquippedCosmetic(key && isGameKey(key) ? key : null, "CARDBACK");
  const faceDown = card === "?";
  const suit = (card[card.length - 1] ?? "S") as SuitChar;
  const rank = card.slice(0, card.length - 1);
  const color = faceDown ? "transparent" : SUIT_COLOR[suit];
  const isButton = !!onClick || !!interactive;
  const Tag = isButton ? "button" : "div";

  const isCourt = rank === "J" || rank === "Q" || rank === "K";
  const isAce = rank === "A";
  const pips = PIP_LAYOUTS[rank];

  return (
    <Tag
      type={isButton ? "button" : undefined}
      disabled={isButton && !onClick ? true : undefined}
      onClick={onClick}
      aria-label={faceDown ? t("a11y.card") : `${RANK_LABEL[rank]}${suit}`}
      className={cn("aso-card", selected && "aso-card--selected", className)}
      style={{
        width: w,
        height: h,
        ...style,
      }}
      data-size={size}
      data-dimmed={dimmed ? "true" : undefined}
      // Stable hooks for tests/tooling: the card id (never for a face-down card)
      // and whether it is clickable right now.
      data-card={faceDown ? undefined : card}
      data-playable={onClick ? "true" : undefined}
    >
      {faceDown ? (
        <span
          className="aso-card__back"
          aria-hidden
          style={
            cardBack
              ? ({ "--cb-a": cardBack.colors.a, "--cb-b": cardBack.colors.b } as React.CSSProperties)
              : undefined
          }
        />
      ) : (
        <span className="aso-card__face" style={{ color }}>
          {/* corners */}
          <span className="aso-card__corner aso-card__corner--tl">
            <CornerIndex rank={rank} suit={suit} color={color} glyph={cornerGlyph} />
          </span>
          <span className="aso-card__corner aso-card__corner--br">
            <CornerIndex rank={rank} suit={suit} color={color} glyph={cornerGlyph} />
          </span>

          {/* center */}
          {isAce ? (
            <span className="aso-card__center">
              <SuitGlyph suit={suit} size={size === "lg" ? 62 : size === "md" ? 47 : 32} color={color} />
            </span>
          ) : isCourt ? (
            <CourtArt rank={rank} suit={suit} color={color} />
          ) : pips ? (
            <span className="aso-card__pips">
              {pips.map((pip, i) => (
                <span
                  key={i}
                  className="aso-card__pip"
                  style={{
                    left: `${pip.x * 100}%`,
                    top: `${pip.y * 100}%`,
                    transform: `translate(-50%,-50%) rotate(${pip.flip ? 180 : 0}deg)`,
                  }}
                >
                  <SuitGlyph suit={suit} size={size === "lg" ? 20 : size === "md" ? 15 : 11} color={color} />
                </span>
              ))}
            </span>
          ) : null}
        </span>
      )}
    </Tag>
  );
});

/** Two-headed art-deco court figure (crown/fan/halberd line art, like real
 *  mirrored courts) inside the brass frame. The figure is a PNG mask
 *  rasterised from the original line art, tinted with the suit colour. */
function CourtArt({ rank, suit, color }: { rank: string; suit: SuitChar; color: string }) {
  const src = COURT_MASK[`${rank}-${suit}`];
  return (
    <span className="aso-card__court">
      <span className="aso-card__court-frame" aria-hidden />
      {src ? (
        <span
          aria-hidden
          data-court={rank}
          // 84% × 92% of the frame, centred — the old vector box.
          style={{ ...maskStyle(src, color), position: "absolute", inset: "4% 8%", zIndex: 1 }}
        />
      ) : null}
    </span>
  );
}
