import { describe, expect, it } from "vitest";
import { legalHref } from "./legalHref";

describe("legalHref — правните страници на езика на играча", () => {
  it("български (и непознат език) → коренът", () => {
    expect(legalHref("/terms", "bg")).toBe("/terms/");
    expect(legalHref("privacy/", undefined)).toBe("/privacy/");
    expect(legalHref("/cookies", "de")).toBe("/cookies/");
  });
  it("английски и италиански → /en/ и /it/ (и с регион, напр. en-GB)", () => {
    expect(legalHref("/terms", "en")).toBe("/en/terms/");
    expect(legalHref("/responsible", "it-IT")).toBe("/it/responsible/");
    expect(legalHref("/accessibility/", "en-GB")).toBe("/en/accessibility/");
  });
});
