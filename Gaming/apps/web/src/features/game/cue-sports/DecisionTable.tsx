import { POCKETS, TABLE } from "@aso/shared";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { feltOnScreen, pocketForSlot } from "./cueControls";
import { at, clothBackground, cqw, disc, type FeltBox } from "./feltDom";

/** Топка за умалената маса — вече оцветена от изгледа. */
export interface MiniBall {
  id: number;
  x: number;
  y: number;
  color: string;
  stripe: boolean;
}

/** Рамка около сукното в единиците на масата (джобовете стърчат в нея). */
const PAD = 0.09;
/** Кутията на умалената маса: сукното + рамката. */
const BOX: FeltBox = { x0: -PAD, y0: -PAD, w: TABLE.w + 2 * PAD, h: TABLE.h + 2 * PAD };

/**
 * Умалена маса В прозореца за решение (обявен джоб, push-out, избор след фал).
 * Прозорецът неизбежно ляга върху част от истинската маса — затова решението
 * носи цялото разположение със себе си: всички топки, джобовете и (при
 * обявяване) самите джобове като бутони на местата им.
 *
 * Рисува се ТОЧНО както играчът вижда масата: 3D камерата гледа от далечния
 * дълъг борд (картината е 2D, завъртяна на 180°), затова при `rotated`
 * топките са огледални по двете оси, а бутонът на екранно място k обявява
 * джоб `pocketForSlot(k, true)` — същото правило като кликът по масата.
 */
export function DecisionTable({
  balls,
  cloth,
  rotated,
  ring,
  onPocket,
}: {
  balls: MiniBall[];
  cloth: { a: string; b: string };
  rotated: boolean;
  /** Топка, която се огражда (осмицата при обявяване на джоб). */
  ring?: number;
  /** Обявяване на джоб: бутон на всеки джоб; без него масата е само за гледане. */
  onPocket?: (pocket: number) => void;
}) {
  const { t } = useTranslation();
  const W = TABLE.w;
  const H = TABLE.h;
  const screen = (x: number, y: number): [number, number] => {
    const p = feltOnScreen(x, y, rotated);
    return [p.x, p.y];
  };
  // Мащабът на топките е увеличен: в истински размер на 18rem маса са по 4px.
  const r = TABLE.ballR * 1.35;
  const pct = (v: number, span: number) => `${((v + PAD) / (span + 2 * PAD)) * 100}%`;

  return (
    <div className="aso-cue-mini" data-decision-table={rotated ? "3d" : "2d"}>
      <div className="aso-cue-mini__frame">
        <div
          className="aso-cue-mini__table"
          aria-hidden="true"
          style={{
            aspectRatio: `${BOX.w} / ${BOX.h}`,
            borderRadius: `${(0.07 / BOX.w) * 100}% / ${(0.07 / BOX.h) * 100}%`,
          }}
        >
          {/* латунният кант и сукното */}
          <span
            className="aso-cue-mini__brass"
            style={{
              ...at(BOX, -0.012, -0.012),
              width: `${((W + 0.024) / BOX.w) * 100}%`,
              height: `${((H + 0.024) / BOX.h) * 100}%`,
              borderRadius: `${(0.02 / BOX.w) * 100}% / ${(0.02 / BOX.h) * 100}%`,
            }}
          />
          <span
            className="aso-cue-mini__cloth"
            style={{
              ...at(BOX, 0, 0),
              width: `${(W / BOX.w) * 100}%`,
              height: `${(H / BOX.h) * 100}%`,
              background: clothBackground(cloth),
            }}
          />
          {POCKETS.map(([px, py], i) => (
            <span key={i} className="aso-cue-mini__hole" style={disc(BOX, px, py, TABLE.pocketR)} />
          ))}
          {balls.map((b) => {
            const [x, y] = screen(b.x, b.y);
            return (
              <Fragment key={b.id}>
                {b.id === ring ? (
                  <span
                    className="aso-cue-mini__ring"
                    style={{ ...disc(BOX, x, y, r * 1.9 + 0.007), borderWidth: cqw(BOX, 0.014) }}
                  />
                ) : null}
                {/* ивица: бяла топка с дебел цветен пръстен (както досега) */}
                <span
                  className="aso-cue-mini__ball"
                  data-mini-ball={b.id}
                  style={
                    b.stripe
                      ? {
                          ...disc(BOX, x, y, r * 1.275),
                          background: "#f4f1e8",
                          border: `${cqw(BOX, r * 0.55)} solid ${b.color}`,
                        }
                      : { ...disc(BOX, x, y, r), background: b.color }
                  }
                />
              </Fragment>
            );
          })}
        </div>
        {onPocket ? (
          <div className="aso-cue-mini__pockets" role="group" aria-label={t("cue.callPocket")}>
            {/* Бутоните са по ЕКРАННО място (горе вляво … долу вдясно). */}
            {POCKETS.map(([sx, sy], slot) => {
              const pocket = pocketForSlot(slot, rotated);
              return (
                <button
                  key={slot}
                  type="button"
                  className="aso-cue-mini__pocket"
                  style={{ left: pct(sx, W), top: pct(sy, H) }}
                  data-pocket={pocket}
                  aria-label={t(`cue.pockets.${slot}`)}
                  title={t(`cue.pockets.${slot}`)}
                  onClick={() => onPocket(pocket)}
                />
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
