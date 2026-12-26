import type { CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { isGameKey } from "@aso/shared";
import { useEquippedCosmetic } from "../../shop/useEquippedCosmetic";
import "./cards.css";

/** Мъничък гръб до броя карти на играч — със същия цвят като гърбовете на масата
 *  (вкл. купения CARDBACK). */
export function MiniBack() {
  const { game } = useParams<{ game: string }>();
  const key = game?.toUpperCase();
  const back = useEquippedCosmetic(key && isGameKey(key) ? key : null, "CARDBACK");
  return (
    <span
      aria-hidden
      className="aso-mini-back"
      style={back ? ({ "--cb-a": back.colors.a, "--cb-b": back.colors.b } as CSSProperties) : undefined}
    />
  );
}
