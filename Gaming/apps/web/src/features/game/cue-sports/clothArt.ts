/**
 * Сукното: турнирен цвят по вид игра и тънък печат (линии, точки) като тебешир.
 */
import { CanvasTexture, Color, SRGBColorSpace } from "three";
import type { CueVariant } from "@aso/shared";
import { TOURNAMENT } from "./cueColors.js";

/** Цветът по подразбиране на CueView, когато няма екипирана козметика. */
const DEFAULT_A = "#1a6e3a";

/** Цвят на сукното: козметиката има думата, но се свежда до реалистична наситеност. */
export function clothColor(variant: CueVariant, cloth: { a: string; b: string }): Color {
  const a = cloth.a.toLowerCase();
  if (a === DEFAULT_A || a === TOURNAMENT[variant]) return new Color(TOURNAMENT[variant]);
  const c = new Color(cloth.a);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL(hsl.h, Math.min(hsl.s, 0.6) * 0.85, Math.min(hsl.l, 0.34));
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
