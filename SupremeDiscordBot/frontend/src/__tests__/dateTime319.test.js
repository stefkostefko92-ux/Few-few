// src/__tests__/dateTime319.test.js
// 3.19.0, Д18.26 — часът и „AM/PM“ (или „ч.“) са един къс. В тясна колона „10:23:38 AM“ се чупеше на
// три реда, а „9:05:11 AM“ — не: mobile-proof падаше само между 10 и 12 ч.
import { describe, it, expect } from "vitest";
import { dateTime } from "../utils/timeAgo";

describe("dateTime", () => {
  const at = new Date(2026, 11, 22, 10, 23, 38);
  it("дели се само между датата и часа", () => {
    expect(dateTime(at, "en-US").split(" ")).toEqual(["12/22/2026,", "10:23:38\u00a0AM"]);
    expect(dateTime(at, "bg-BG").split(" ").at(-1)).toMatch(/^10:23:38\u00a0ч\.$/);
  });
  it("24-часов запис без наставка остава на два къса", () => {
    expect(dateTime(at, "de-DE").split(" ")).toHaveLength(2);
  });
});
