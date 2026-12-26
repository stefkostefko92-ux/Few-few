import { describe, expect, it } from "vitest";
import { clearScroll, type Box } from "./clearScroll";

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});
const popup = box(443, 92, 480, 188);
const after = (r: Box, by: number) => ({ top: r.top - by, bottom: r.bottom - by });
const clear = (r: Box, by: number) => after(r, by).bottom <= popup.top || after(r, by).top >= popup.bottom;

describe("clearScroll — прозорецът не покрива това, по което се решава", () => {
  it("нищо не е покрито → не мърда страницата", () => {
    expect(clearScroll({ popup, parts: [box(540, 400, 286, 130)], scrollY: 200, maxScroll: 300 })).toBe(0);
    // встрани от прозореца, макар и на същата височина
    expect(clearScroll({ popup, parts: [box(20, 100, 200, 130)], scrollY: 200, maxScroll: 300 })).toBe(0);
  });

  it("кент: знакът е чист над прозореца, но ръката е покрита с 13 px → и двете излизат под него", () => {
    const sign = box(640, 74, 86, 14);
    const hand = box(540, 267, 286, 130);
    const by = clearScroll({ popup, parts: [sign, hand], scrollY: 300, maxScroll: 300, side: "below" });
    expect(by).toBeLessThan(0);
    expect(clear(sign, by) && clear(hand, by)).toBe(true);
  });

  it("избира най-малкото превъртане, което изчиства всичко", () => {
    const hand = box(540, 270, 286, 130);
    expect(clearScroll({ popup, parts: [hand], scrollY: 300, maxScroll: 600 })).toBe(270 - (280 + 8));
  });

  it("страницата не може да се върне нагоре → частта минава над прозореца", () => {
    const hand = box(540, 200, 286, 130);
    expect(clearScroll({ popup, parts: [hand], scrollY: 10, maxScroll: 600 })).toBe(330 - (92 - 8));
  });

  it("няма как да се изчистят всички → първата покрита част, на поисканата страна", () => {
    const hand = box(540, 200, 286, 130);
    const tall = box(540, -400, 286, 1200);
    const by = clearScroll({ popup, parts: [hand, tall], scrollY: 300, maxScroll: 320, side: "below" });
    expect(by).toBe(200 - 288);
  });
});
