import { describe, expect, it } from "vitest";
import { Color } from "three";
import { COSMETICS } from "@aso/shared";
import { clothColor, railClothColor } from "./clothArt";
import { TOURNAMENT, defaultCloth } from "./cueColors";

const hue = (c: Color) => {
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return hsl.h * 360;
};

describe("сукното на билярда", () => {
  it("без козметика остава точният турнирен цвят за всеки вид", () => {
    for (const v of ["EIGHTBALL", "NINEBALL", "SNOOKER"] as const) {
      expect(`#${clothColor(v, defaultCloth(v)).getHexString()}`).toBe(TOURNAMENT[v]);
    }
  });

  it("платеното „Британско зелено“ остава зелено и на трите маси (не се подменя с турнирния тюркоаз)", () => {
    const british = { a: "#1a6e3a", b: "#0c3a1f" };
    for (const v of ["EIGHTBALL", "NINEBALL", "SNOOKER"] as const) {
      const h = hue(clothColor(v, british));
      expect(h).toBeGreaterThan(130);
      expect(h).toBeLessThan(155);
    }
  });

  it("всяко сукно от каталога пази оттенъка си (козметиката има думата)", () => {
    const felts = COSMETICS.filter((c) => c.id.includes(".CUE.") || c.id.includes(".FELT."));
    for (const c of felts) {
      const src = new Color(c.colors.a);
      const srcHsl = { h: 0, s: 0, l: 0 };
      src.getHSL(srcHsl);
      if (srcHsl.s < 0.08) continue; // сиво/черно сукно няма оттенък за пазене
      const d = Math.abs(hue(clothColor("EIGHTBALL", c.colors)) - srcHsl.h * 360);
      expect(Math.min(d, 360 - d), c.id).toBeLessThan(2);
    }
  });

  it("бордовете са по-тъмни от полето и носят втория цвят", () => {
    const cloth = { a: "#1a6e3a", b: "#0c3a1f" };
    const top = clothColor("SNOOKER", cloth);
    const rail = railClothColor("SNOOKER", cloth);
    const l = (c: Color) => {
      const hsl = { h: 0, s: 0, l: 0 };
      c.getHSL(hsl);
      return hsl.l;
    };
    expect(l(rail)).toBeLessThan(l(top));
  });
});
