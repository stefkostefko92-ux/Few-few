// express-rate-limit 8 проверява дали custom keyGenerator вика ТЕХНИЯ ipKeyGenerator и иначе пише
// ValidationError (ERR_ERL_KEY_GEN_IPV6) при всеки лимитер. Ние групираме IPv6 по /56 сами
// (lib/ipKey.js, тествано), затова опциите изключват точно тази проверка — и нищо друго.
import { describe, it, expect, vi } from "vitest";
import rateLimit from "express-rate-limit";
import { ipLimiterOptions, ipKeyGenerator } from "../lib/ipKey.js";

describe("ipLimiterOptions", () => {
  it("лимитерът се създава без ValidationError за IPv6 ключа", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    rateLimit({ windowMs: 60_000, limit: 5, ...ipLimiterOptions });
    const logged = err.mock.calls.flat().map(String).join("\n");
    err.mockRestore();
    expect(logged).not.toMatch(/ERR_ERL_KEY_GEN_IPV6/);
  });

  it("ключът остава нашият: IPv6 по /56, изключена е само проверката за IPv6 помощника", () => {
    expect(ipLimiterOptions.keyGenerator).toBe(ipKeyGenerator);
    expect(ipLimiterOptions.validate).toEqual({ keyGeneratorIpFallback: false });
    expect(ipKeyGenerator({ ip: "2001:db8:abcd:12ff::1" })).toBe("2001:db8:abcd:1200::/56");
  });
});
