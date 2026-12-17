// bot/src/__tests__/selectChoices.test.js
// Одит 15.12.2026 (№7): въпрос с избор в DM кандидатура.
// Discord приема до 25 опции по 100 знака и ОТХВЪРЛЯ меню с повторени value-та.
// Два дълги варианта с еднакво начало ставаха еднакви след рязането на 100 знака →
// менюто не се изпращаше и DM сесията „замръзваше“.
import { describe, it, expect, vi } from "vitest";

vi.mock("../utils/api.js", () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
const { selectChoiceValues } = await import("../utils/formSession.js");

describe("selectChoiceValues", () => {
  it("реже до 100 знака и маха повторените след рязането", () => {
    const a = "А".repeat(100) + " вариант 1";
    const b = "А".repeat(100) + " вариант 2";
    expect(selectChoiceValues([a, b, "Друго"])).toEqual(["А".repeat(100), "Друго"]);
  });
  it("най-много 25 и без празни", () => {
    const many = Array.from({ length: 30 }, (_, i) => `в${i}`);
    expect(selectChoiceValues(["", "   ", ...many])).toHaveLength(25);
    expect(selectChoiceValues(["", "   ", ...many])[0]).toBe("в0");
  });
  it("празен или липсващ списък → празен масив (въпросът пада към текстов)", () => {
    expect(selectChoiceValues(undefined)).toEqual([]);
    expect(selectChoiceValues([null, ""])).toEqual([]);
  });
});
