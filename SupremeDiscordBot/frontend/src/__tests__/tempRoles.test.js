// frontend/src/__tests__/tempRoles.test.js
// 3.20.0 (ВР5, docs/TEMP_ROLES_SPEC.md) — страницата „Временни роли“: сортиране по роля и по
// оставащо време, оставащото време като текст, навигация, 8 езика.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { sortTempRoles, nextSort, timeLeft, DURATION_PRESETS, MAX_HOURS, PAGE_SIZE, TEMP_ROLE_CODES, hoursValid } from "../lib/tempRoles.js";
import { buildServerNav, buildSearchIndex } from "../components/dashboardNav.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(SRC, p), "utf8");
const LANGS = ["en", "bg", "de", "es", "fr", "it", "nl", "pl"];

const names = { r1: "VIP", r2: "Арена", r3: "artist" };
const roleName = (id) => names[id];
const item = (id, roleId, expiresAt) => ({ id, roleId, userId: `u${id}`, expiresAt });
const list = [
  item("a", "r1", "2026-12-26T00:00:00Z"), item("b", "r2", "2026-12-25T00:00:00Z"),
  item("c", "r1", "2026-12-24T00:00:00Z"), item("d", "r3", "2027-01-01T00:00:00Z"),
];
const ids = (x) => x.map((i) => i.id).join("");

describe("ВР5.2 — сортиране", () => {
  it("по оставащо време, в двете посоки", () => {
    expect(ids(sortTempRoles(list, { key: "left", dir: "asc" }, roleName, "en"))).toBe("cbad");
    expect(ids(sortTempRoles(list, { key: "left", dir: "desc" }, roleName, "en"))).toBe("dabc");
  });
  it("по роля: по ИМЕТО, без значение от главни букви; в една роля — първо изтичащият по-рано", () => {
    expect(ids(sortTempRoles(list, { key: "role", dir: "asc" }, roleName, "en"))).toBe("dcab");
    // Обратната посока обръща ролите, не и времето вътре в тях.
    expect(ids(sortTempRoles(list, { key: "role", dir: "desc" }, roleName, "en"))).toBe("bcad");
  });
  it("изтрита роля (без име) отива накрая, в двете посоки", () => {
    const withGone = [item("x", "gone", "2026-12-20T00:00:00Z"), ...list];
    for (const dir of ["asc", "desc"]) expect(ids(sortTempRoles(withGone, { key: "role", dir }, roleName, "en")).at(-1)).toBe("x");
  });
  it("не пипа подадения масив", () => {
    const before = ids(list);
    sortTempRoles(list, { key: "left", dir: "asc" }, roleName, "en");
    expect(ids(list)).toBe(before);
  });
  it("щракване: нова колона → възходящо, същата → обратно", () => {
    expect(nextSort({ key: "left", dir: "asc" }, "left")).toEqual({ key: "left", dir: "desc" });
    expect(nextSort({ key: "left", dir: "desc" }, "left")).toEqual({ key: "left", dir: "asc" });
    expect(nextSort({ key: "left", dir: "desc" }, "role")).toEqual({ key: "role", dir: "asc" });
  });
});

describe("оставащо време", () => {
  const H = 3_600_000, M = 60_000;
  const t = (k, v) => ({ "temp.unit.d": `${v.n} d`, "temp.unit.h": `${v.n} h`, "temp.unit.m": `${v.n} min` })[k];
  it.each([[49 * H, "2 d 1 h"], [48 * H, "2 d"], [5 * H + 12 * M, "5 h 12 min"], [12 * M, "12 min"], [20_000, "1 min"]])("%i ms → %s", (ms, out) => {
    expect(timeLeft(ms, t)).toBe(out);
  });
  it("изтекла → null (страницата пише „маха се“)", () => {
    expect(timeLeft(0, t)).toBeNull();
    expect(timeLeft(-1, t)).toBeNull();
  });
});

describe("часовете във формата", () => {
  it("цели, 1–8760", () => {
    expect([1, "24", 8760].every(hoursValid)).toBe(true);
    expect([0, "", "1.5", 8761, "abc", -3, null].some(hoursValid)).toBe(false);
    expect(DURATION_PRESETS.every((p) => hoursValid(p.hours))).toBe(true);
    expect(MAX_HOURS).toBe(8760);
  });
});

describe("страницата", () => {
  const page = () => read("pages/TempRolesPage.jsx");
  it("има маршрут, място в менюто „Общност“ и я намира търсенето", () => {
    expect(read("App.jsx")).toMatch(/path=":serverId\/temp-roles" element=\{<TempRolesPage \/>\}/);
    const nav = buildServerNav("1", (k) => k);
    expect(nav.find((g) => g.key === "community").items.map((i) => i.to)).toContain("/dashboard/1/temp-roles");
    expect(buildSearchIndex(nav).some((i) => i.to === "/dashboard/1/temp-roles")).toBe(true);
  });
  it("заглавията за сортиране са бутони, а посоката я чува и екранният четец", () => {
    expect(page()).toMatch(/aria-sort=/);
    expect(page()).toMatch(/type="button"/);
  });
  it("имената се питат на страници от най-много 100 (границата на заявката)", () => {
    expect(PAGE_SIZE).toBeLessThanOrEqual(50); // човек + кой я е дал = две ID-та на ред
  });
  it("закъснял отговор не затваря друг отворен прозорец: затварянето е на самото извикване, а то мълчи след демонтиране", () => {
    expect(page()).toMatch(/save\.mutate\(undefined, \{ onSuccess: onClose \}\)/);
    const saved = page().slice(page().indexOf("const saved ="), page().indexOf("const roleCell"));
    expect(saved).not.toMatch(/setEditing/);
  });
  it("грешките се превеждат по код, не се показва английският текст от сървъра", () => {
    expect(page()).toMatch(/temp\.err\.\$\{/);
    expect(page()).not.toMatch(/response\?\.data\?\.error/);
  });
});

describe("3.22.1 — търсенето на човек", () => {
  it("„Търси“ със същото име пита пак: след грешка бутонът не остава без ефект", () => {
    const src = read("components/MemberSearch.jsx");
    expect(src).toMatch(/if \(name === searchFor\) people\.refetch\(\);/);
    expect(src.match(/setSearchFor\(/g), "едно място, и за Enter, и за бутона").toHaveLength(1);
  });
});

describe("ВР5.7 — на 8 езика", () => {
  const used = () => [...read("pages/TempRolesPage.jsx").matchAll(/["'`](temp\.[A-Za-z0-9.]+)["'`]/g)].map((m) => m[1]);
  it.each(LANGS)("%s", async (lang) => {
    const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
    const keys = new Set([...used(), "nav.tempRoles", ...TEMP_ROLE_CODES.map((c) => `temp.err.${c}`), ...DURATION_PRESETS.map((p) => p.label), "temp.unit.d", "temp.unit.h", "temp.unit.m"]);
    for (const k of keys) expect(dict[k], `${lang}: ${k}`).toBeTruthy();
  });
  it("кодовете са същите като в бота", () => {
    const bot = readFileSync(join(SRC, "..", "..", "bot", "src", "utils", "tempRoles.js"), "utf8");
    const block = bot.slice(bot.indexOf("TEMP_ROLE_CODES"), bot.indexOf("]", bot.indexOf("TEMP_ROLE_CODES")));
    const codes = [...block.matchAll(/"([A-Z_]+)"/g)].map((m) => m[1]);
    expect(TEMP_ROLE_CODES.filter((c) => c !== "BOT_OFFLINE").sort()).toEqual(codes.sort());
  });
});
