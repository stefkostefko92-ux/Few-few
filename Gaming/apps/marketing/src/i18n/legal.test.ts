import { describe, expect, it } from "vitest";
import { LEGAL } from "./legal";

// Правните страници са с еднаква структура на трите езика: същите раздели,
// абзаци и брой точки — иначе някой език тихо пропуска задължение.
describe("правните страници — паритет bg/en/it", () => {
  for (const page of ["terms", "privacy", "cookies", "responsible"] as const) {
    it(page, () => {
      const shape = (l: "bg" | "en" | "it") =>
        LEGAL[l][page].blocks.map((b) => (b.type === "ul" ? `ul${b.items.length}` : b.type)).join(",");
      expect(shape("en")).toBe(shape("bg"));
      expect(shape("it")).toBe(shape("bg"));
    });
  }

  it("сроковете за съхранение в политиката съвпадат с нощната задача (90 дни, 12 месеца, 6/24 месеца)", () => {
    const privacy = JSON.stringify(LEGAL.bg.privacy.blocks);
    for (const s of ["90 дни след прочитане", "до 12 месеца", "до 6 месеца", "до 24 месеца"]) expect(privacy).toContain(s);
  });
});
