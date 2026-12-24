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

// Вторият преглед на #561: и лимитерите извън index.js (gdpr, publicApi) ключуват през req.ip —
// всеки такъв лимитер носи validate, иначе v8 пише ValidationError при старта.
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

describe("всеки лимитер с IP ключ носи validate", () => {
  it("src/**/*.js: rateLimit({…req.ip…}) → validate", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const files = [];
    const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === "__tests__" || e.name === "node_modules") continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p); else if (p.endsWith(".js")) files.push(p);
    } };
    walk(root);
    const bad = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/rateLimit\(\{[\s\S]*?\n\}\)/g)) {
        if (/req\.ip|ipKeyGenerator/.test(m[0]) && !/validate:/.test(m[0])) bad.push(`${f.slice(root.length + 1)}: ${m[0].split("\n")[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
