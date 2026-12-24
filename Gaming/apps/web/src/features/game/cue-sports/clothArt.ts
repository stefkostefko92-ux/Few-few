/**
 * Сукното: турнирен цвят по вид игра и тънък печат (линии, точки) като тебешир.
 */
import { CanvasTexture, Color, SRGBColorSpace } from "three";
import type { CueVariant } from "@aso/shared";
import { TOURNAMENT } from "./cueColors.js";

/** Тон на сукното: турнирният цвят остава точен, а цвят от козметиката се свежда до
 *  реалистична наситеност и яркост (камгарното сукно не е неоново). Козметиката се
 *  разпознава по цвета си, не по „подразбиране“: „Британско зелено“ (#1a6e3a) е платен
 *  артикул и трябва да остане зелено, а не да се подменя с турнирния тюркоаз. */
function tone(variant: CueVariant, hex: string): Color {
  if (hex.toLowerCase() === TOURNAMENT[variant]) return new Color(TOURNAMENT[variant]);
  const c = new Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL(hsl.h, Math.min(hsl.s, 0.6) * 0.85, Math.min(hsl.l, 0.34));
}

/** Цвят на игралното поле — от първия цвят (a) на сукното. */
export function clothColor(variant: CueVariant, cloth: { a: string; b: string }): Color {
  return tone(variant, cloth.a);
}

/** Сукното на бордовете: малко по-тъмно, към втория цвят (b) на козметиката — под ъгъл
 *  истинското сукно изглежда по-тъмно, а козметиката така носи и двата си цвята. */
export function railClothColor(variant: CueVariant, cloth: { a: string; b: string }): Color {
  return tone(variant, cloth.a).lerp(tone(variant, cloth.b), 0.35);
}

/**
 * Печат върху сукното (прозрачен платно 1024 px на единица): снукър — линията на
 * „баулк“, „D“ и петте точки; пул — точките на главата, центъра и крака (рака).
 * Позициите следват стартовите разположения на game-core.
 */
export function markingsTexture(variant: CueVariant, W: number, H: number): CanvasTexture {
  const ppu = 1024;
  const c = document.createElement("canvas");
  c.width = W * ppu;
  c.height = H * ppu;
  const ctx = c.getContext("2d")!;
  const dot = (x: number, y: number, r: number): void => {
    ctx.beginPath();
    ctx.arc(x * ppu, y * ppu, r * ppu, 0, Math.PI * 2);
    ctx.fill();
  };
  ctx.strokeStyle = "rgba(236,240,232,0.5)";
  ctx.fillStyle = "rgba(236,240,232,0.5)";
  ctx.lineWidth = 0.0032 * ppu;
  if (variant === "SNOOKER") {
    const bx = 0.42; // както в game-core: баулк и „D“ ограничават поставянето на бялата
    const my = H / 2;
    ctx.beginPath();
    ctx.moveTo(bx * ppu, 0);
    ctx.lineTo(bx * ppu, H * ppu);
    ctx.stroke();
    ctx.beginPath(); // „D“: полукръг към страната на баулк
    ctx.arc(bx * ppu, my * ppu, 0.18 * ppu, Math.PI / 2, Math.PI * 1.5);
    ctx.stroke();
    // точките са там, където game-core поставя цветните топки
    for (const [x, y] of [
      [0.45, my],
      [0.45, my - 0.28],
      [0.45, my + 0.28],
      [1.0, my],
      [1.5, my],
      [1.75, my],
    ] as const)
      dot(x, y, 0.0045);
  } else {
    // линията на главата (разбиването е зад нея) и точките на главата, центъра и крака
    ctx.beginPath();
    ctx.moveTo(0.5 * ppu, 0);
    ctx.lineTo(0.5 * ppu, H * ppu);
    ctx.strokeStyle = "rgba(236,240,232,0.16)";
    ctx.stroke();
    for (const x of [0.5, 1.0, 1.35]) dot(x, H / 2, 0.0055);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
