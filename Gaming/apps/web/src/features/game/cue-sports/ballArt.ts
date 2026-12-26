/**
 * Топки: цветове по правилата (WPA за пул, снукър) и еквиректангулярната
 * текстура на фенолната топка — цвят, ивица, бели кръгове с номера (с черта
 * под 6 и 9) и червените точки на бялата (стил Aramith).
 */
import { CanvasTexture, SRGBColorSpace } from "three";
import type { CueVariant } from "@aso/shared";
import { ballColor, CUE_WHITE, isStripe } from "./cueColors.js";

/**
 * Текстура на топка за пул. Височина H (ширина 2H). u=0.25 е към +Z, u=0.75 — към −Z:
 * двата кръга са там. Радиусът е ~31° — като истинския 31,75 мм кръг върху 57 мм топка.
 */
export function ballTexture(id: number, variant: CueVariant, H: number): CanvasTexture {
  const W = H * 2;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const stripe = isStripe(id, variant);
  const col = ballColor(id, variant);

  ctx.fillStyle = stripe || id === 0 ? CUE_WHITE : col;
  ctx.fillRect(0, 0, W, H);
  if (stripe) {
    ctx.fillStyle = col;
    ctx.fillRect(0, H * 0.28, W, H * 0.44); // лентата около екватора, ±40°
  }

  if (id === 0) {
    // Aramith: шест червени точки по осите (екватор: 4, полюси: 2)
    const rp = H * 0.026;
    ctx.fillStyle = "#c4201f";
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      ctx.beginPath();
      ctx.ellipse(u * W, H / 2, rp, rp, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillRect(0, 0, W, rp); // полюсите се разтягат по цялата ширина
    ctx.fillRect(0, H - rp, W, rp);
  } else {
    const rad = H * 0.185;
    for (const u of [0.25, 0.75]) {
      const cx = u * W;
      const cy = H / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fillStyle = "#f6f1e4";
      ctx.fill();
      const size = rad * (id >= 10 ? 1.28 : 1.62);
      ctx.fillStyle = "#14130f";
      ctx.font = `800 ${size}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(id), cx, cy + size * 0.04);
      if (id === 6 || id === 9)
        ctx.fillRect(cx - size * 0.3, cy + size * 0.47, size * 0.6, Math.max(2, size * 0.07));
    }
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
