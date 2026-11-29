import { describe, expect, it } from "vitest";
import { safeReturnPath } from "./returnPath";

describe("safeReturnPath — след входа обратно, но само вътре в приложението", () => {
  it("вътрешен път с query и hash се пази", () => {
    expect(safeReturnPath("/play/belote?room=1#x")).toBe("/play/belote?room=1#x");
  });
  it("чужд хост, протокол или нищо → лобито", () => {
    expect(safeReturnPath("//evil.example/x")).toBe("/");
    expect(safeReturnPath("https://evil.example")).toBe("/");
    expect(safeReturnPath(undefined)).toBe("/");
    expect(safeReturnPath(42)).toBe("/");
  });
  it("/login не е цел (без цикъл)", () => {
    expect(safeReturnPath("/login")).toBe("/");
  });
});
