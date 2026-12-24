import { memo, useEffect } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { isGameKey } from "@aso/shared";
import { cn } from "../../../ui";
import { useEquippedCosmetic } from "../../shop/useEquippedCosmetic";
import { SuitGlyph, SUIT_COLOR, type SuitChar } from "./suits";
import { PIP_LAYOUTS, RANK_LABEL } from "./pips";

/** Портретите K/Q/J по масти — рендери (scripts/bake/cards), огледални половини. */
const COURT_ART: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob<string>("./img/court-*.webp", { eager: true, import: "default" })).map(
    ([path, url]) => [path.slice("./img/court-".length, -".webp".length), url],
  ),
);

let courtsWarmed = false;
/** Тегли портретите в покой, веднъж на сесия: иначе първата фигура излиза на масата
 *  празна и лицето се появява след нея. При „пестене на данни“ — само при нужда. */
function warmCourts(): void {
  if (courtsWarmed || typeof window === "undefined") return;
  courtsWarmed = true;
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return;
  const load = () => {
    for (const url of Object.values(COURT_ART)) new Image().src = url;
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(load, { timeout: 4000 });
  else setTimeout(load, 1500);
}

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
function CornerIndex({
  rank,
  suit,
  color,
  glyph,
  turned,
}: {
  rank: string;
  suit: SuitChar;
  color: string;
  glyph: number;
  /** Долният ъгъл е завъртян на 180°: семето е обърнатият рендер, завъртян обратно. */
  turned?: boolean;
}) {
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
      <SuitGlyph suit={suit} size={glyph} flip={turned} style={turned ? { transform: "rotate(180deg)" } : undefined} />
    </div>
  );
}

/**
 * A premium playing card rendered as DOM + pre-rendered art (enamelled suits in
 * classic pip layouts, portrait courts, jewelled aces, foil-stamped back). Built to scale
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
  const cornerGlyph = size === "lg" ? 17 : size === "md" ? 13 : 10;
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
  // Деветката и десетката са най-гъсти: малко по-дребни семена, за да не се допират.
  const pipSize = (size === "lg" ? 23 : size === "md" ? 17 : 12) * (rank === "9" || rank === "T" ? 0.87 : 1);
  useEffect(warmCourts, []);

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
          {/* при малката фигура портретът заема и дясното поле — остава само горният индекс */}
          {isCourt && size === "sm" ? null : (
            <span className="aso-card__corner aso-card__corner--br">
              <CornerIndex rank={rank} suit={suit} color={color} glyph={cornerGlyph} turned />
            </span>
          )}

          {/* center */}
          {isAce ? (
            <span className="aso-card__center">
              <SuitGlyph suit={suit} size={size === "lg" ? 84 : size === "md" ? 60 : 38} jewel />
            </span>
          ) : isCourt ? (
            <CourtArt rank={rank} src={COURT_ART[`${rank}-${suit}`]} />
          ) : pips ? (
            <span className="aso-card__pips">
              {pips.map((pip, i) => (
                <span
                  key={i}
                  className="aso-card__pip"
                  style={{
                    left: `${pip.x * 100}%`,
                    top: `${pip.y * 100}%`,
                    transform: "translate(-50%,-50%)",
                  }}
                >
                  <SuitGlyph suit={suit} size={pipSize} flip={pip.flip} />
                </span>
              ))}
            </span>
          ) : null}
        </span>
      )}
    </Tag>
  );
});

/** Портретът на фигурата (или жокера): снимка в тънка златна рамка, вградена в картона. */
export function CourtArt({ rank, src }: { rank: string; src: string | undefined }) {
  return (
    <span
      aria-hidden
      className="aso-card__court"
      data-court={rank}
      style={src ? { backgroundImage: `url("${src}")` } : undefined}
    />
  );
}
