import { describe, expect, it } from "vitest";
import { POCKETS, TABLE } from "@aso/shared";
import { at, cqw, disc, FELT, type FeltBox } from "./feltDom";

const num = (v: unknown) => parseFloat(String(v));

describe("feltDom — 2D масата в проценти (без SVG)", () => {
  it("топка в центъра на сукното е центрирана и с диаметър 2r", () => {
    const s = disc(FELT, 1, 0.5, TABLE.ballR);
    expect(num(s.left) + num(s.width) / 2).toBeCloseTo(50, 6);
    expect(num(s.top) + num(s.height) / 2).toBeCloseTo(50, 6);
    expect(num(s.width)).toBeCloseTo(((2 * TABLE.ballR) / TABLE.w) * 100, 6);
    expect(num(s.height)).toBeCloseTo(((2 * TABLE.ballR) / TABLE.h) * 100, 6);
  });

  it("сукното е 2:1, затова кръгът е кръг (еднакви пиксели по двете оси)", () => {
    const s = disc(FELT, 0.3, 0.7, TABLE.pocketR);
    const px = 1000; // ширина на масата
    expect((num(s.width) / 100) * px).toBeCloseTo((num(s.height) / 100) * (px / 2), 6);
  });

  it("джобовете са в ъглите и по средата на дългите бордове", () => {
    const pts = POCKETS.map(([x, y]) => at(FELT, x, y));
    expect(pts.map((p) => [num(p.left), num(p.top)])).toEqual([
      [0, 0],
      [50, 0],
      [100, 0],
      [0, 100],
      [50, 100],
      [100, 100],
    ]);
  });

  it("кутията на умалената маса отчита рамката", () => {
    const PAD = 0.09;
    const box: FeltBox = { x0: -PAD, y0: -PAD, w: TABLE.w + 2 * PAD, h: TABLE.h + 2 * PAD };
    const p = at(box, 0, 0);
    expect(num(p.left)).toBeCloseTo((PAD / box.w) * 100, 6);
    expect(num(p.top)).toBeCloseTo((PAD / box.h) * 100, 6);
  });

  it("дебелините са в cqw: една единица = 50cqw на сукното", () => {
    expect(cqw(FELT, 1)).toBe("50cqw");
  });
});
