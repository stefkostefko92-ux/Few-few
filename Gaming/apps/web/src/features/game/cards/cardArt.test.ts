import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Картите са рендери: липсващ файл е празна карта на масата, а тежък — бавно раздаване.
const dir = fileURLToPath(new URL(".", import.meta.url));
const css = readFileSync(`${dir}suits.css`, "utf8");
const kb = (f: string) => statSync(`${dir}img/${f}`).size / 1024;

describe("картинките на тестето", () => {
  it("всяка фигура по всяка боя (и жокерът) има портрет в бюджета", () => {
    const files = ["K", "Q", "J"].flatMap((r) => ["S", "H", "D", "C"].map((s) => `court-${r}-${s}.webp`));
    let total = 0;
    for (const f of [...files, "joker.webp"]) {
      expect(existsSync(`${dir}img/${f}`), f).toBe(true);
      expect(kb(f), f).toBeLessThan(70);
      total += kb(f);
    }
    expect(total).toBeLessThan(650);
  });

  it("suits.css сочи само към съществуващи файлове", () => {
    const urls = [...css.matchAll(/url\("\.\/img\/([^"]+)"\)/g)].map((m) => m[1]!);
    expect(urls.length).toBe(18);
    for (const f of urls) expect(kb(f), f).toBeLessThan(40);
  });

  it("всяка боя има прав, обърнат и голям знак; карото и спатията — и в четирицветно", () => {
    const has = (sel: string) => expect(css.includes(sel), sel).toBe(true);
    for (const s of ["S", "H", "D", "C"]) {
      has(`\n.aso-suit[data-suit="${s}"] {`);
      has(`\n.aso-suit[data-suit="${s}"][data-flip] {`);
      has(`\n.aso-suit--jewel[data-suit="${s}"] {`);
    }
    for (const s of ["D", "C"]) {
      const root = `:root[data-four-color="true"] .aso-suit`;
      has(`${root}[data-suit="${s}"] {`);
      has(`${root}[data-suit="${s}"][data-flip] {`);
      has(`${root}--jewel[data-suit="${s}"] {`);
    }
  });
});
