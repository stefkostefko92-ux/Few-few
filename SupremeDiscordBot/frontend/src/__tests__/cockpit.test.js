// frontend/src/__tests__/cockpit.test.js
// „Кокпит“ (собственикът, 28.11.2026) — правилата, които се чупят тихо:
//   • наклонът по мишката е ограничен до няколко градуса (иначе текстът в екраните се чете трудно);
//   • движението спира само (WCAG 2.2.2): нито една анимация на кабината не е безкрайна и
//     всички са зад `prefers-reduced-motion: no-preference`;
//   • остриетата нямат правоъгълен фон — правилото е с !important ИЗВЪН @layer, защото
//     Tailwind `@apply` маха !important от копираното във вариантите (видяно в билда);
//   • подът е растер на диска и HUD-ът ползва само съществуващи ключове на всеки език.
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { rigTilt, reactorScale, REACTOR_SCALE, REACTOR_SCALE_PHONE, REACTOR_SCALE_WIDE } from "../components/Cockpit.jsx";
import { DASHBOARD_LOCALES } from "../i18n/dashboard/all.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(SRC, "index.css"), "utf8");
const home = readFileSync(join(SRC, "pages", "ServerHome.jsx"), "utf8");

describe("наклонът на такелажа", () => {
  it("в центъра е нула, в ъгъла — най-много 3° / 2°", () => {
    expect(rigTilt(0, 0)).toEqual({ ry: 0, rx: 0 });
    expect(rigTilt(0.5, -0.5)).toEqual({ ry: 3, rx: 2 });
  });
  it("мишка извън сцената не накланя повече от ъгъла", () => {
    expect(rigTilt(9, 9)).toEqual(rigTilt(0.5, 0.5));
    expect(rigTilt(-9, -9)).toEqual(rigTilt(-0.5, -0.5));
  });
  it("на xl реакторът минава зад екраните; на таблет и телефон е по-тесен", () => {
    expect(reactorScale(1440)).toBe(REACTOR_SCALE_WIDE);
    expect(reactorScale(1280)).toBe(REACTOR_SCALE_WIDE);
    expect(reactorScale(1279)).toBe(REACTOR_SCALE);
    expect(reactorScale(767)).toBe(REACTOR_SCALE_PHONE);
    expect(REACTOR_SCALE_WIDE).toBeGreaterThan(2);
    expect(REACTOR_SCALE_PHONE).toBeLessThan(REACTOR_SCALE);
  });
});

describe("движението в кабината спира само", () => {
  const cockpit = css.slice(css.indexOf("Кокпит — кабината"), css.indexOf("Landing hero"));
  it("секцията съществува", () => expect(cockpit.length).toBeGreaterThan(500));
  it("нито една анимация на кабината не е безкрайна", () => {
    expect(cockpit).not.toMatch(/animation:[^;]*infinite/);
  });
  it("всяка анимация на кабината е зад prefers-reduced-motion: no-preference", () => {
    const outside = cockpit.replace(/@media \(prefers-reduced-motion: no-preference\) \{[^}]*\}[^}]*\}/g, "");
    expect(outside).not.toMatch(/\banimation:/);
  });
  it("активният пункт в менюто свети веднъж, не безкрайно", () => {
    expect(css).toMatch(/\.cs-nav-on \{ animation: cs-nav-in [^;]* 1; \}/);
  });
});

describe("остриетата", () => {
  it("правоъгълният фон и рамката са изключени с !important извън @layer", () => {
    const rule = css.match(/:is\(\[class~="cs-btn"\][^{]*\{([^}]*)\}/);
    expect(rule, "правилото липсва").not.toBeNull();
    expect(rule[1]).toMatch(/background-color: transparent !important/);
    expect(rule[1]).toMatch(/border-width: 0 !important/);
    const layers = css.slice(css.indexOf("@layer components {"), css.indexOf("@layer utilities {"));
    expect(layers.includes(rule[0]), "в @layer Tailwind го копира без !important").toBe(false);
  });
  it("фокусът е контур на острието (::before), не на правоъгълника", () => {
    expect(css).toMatch(/\.cs-btn:focus-visible::before \{ outline: 2px solid/);
  });
  it("никоя страница не боядисва остриe с bg-* (правоъгълник под наклона)", () => {
    for (const f of ["pages/SecurityPage.jsx", "pages/AdminOpsTabs.jsx"]) {
      const s = readFileSync(join(SRC, f), "utf8");
      expect(s, f).not.toMatch(/cs-btn-primary bg-(danger|warning)/);
    }
  });
  it("призрачният бутон за триене остава червен при посочване (не лаймов)", () => {
    // `.cs-btn-ghost:hover { color: lime }` е (0,2,0) и бие `.text-danger` (0,1,0) — ревю на Кодаджията.
    expect(css).toMatch(/\.cs-btn-ghost\.text-danger:hover \{ color: #ef4444; \}/);
    expect(css).toMatch(/\.cs-btn-ghost\.text-warning:hover \{ color: #fbbf24; \}/);
  });
});

describe("кабината не скролва настрани и не лъже при зареждане", () => {
  it("платното на реактора се реже по двете оси и гасне горе/долу (не минава през заглавието)", () => {
    expect(css).toMatch(/\.cp-gl-clip \{[^}]*overflow: hidden;[^}]*mask-image: linear-gradient/);
    const cockpit = css.slice(css.indexOf("Кокпит — кабината"), css.indexOf("Landing hero"));
    expect(cockpit).not.toMatch(/overflow-x: clip/);
  });
  it("HUD-ът реже завъртените пръстени (иначе 3 px скрол на телефон по време на завъртането)", () => {
    expect(css).toMatch(/\.cp-hud \{[^}]*overflow: hidden;/);
  });
  it("подът в сцената е яркостна маска само зад @supports (иначе лаймов правоъгълник)", () => {
    expect(css).toMatch(/\.cp-gl-clip::before \{ content: none; \}/);
    expect(css).toMatch(/@supports \(mask-mode: luminance\) \{\s*\.cp-gl-clip::before \{[^}]*mask-mode: luminance;/);
  });
  it("„още няма оценки“ не се показва, докато данните се зареждат", () => {
    expect(home).toMatch(/hint=\{loading \|\| !satisfaction \? undefined :/);
  });
  it("делтата на кандидатурите е в конзолния ред", () => {
    expect(home).toMatch(/apps: withDelta\(k\?\.applications\)/);
  });
});

describe("четимост на кирилицата и остриетата (ревю на Дизайнера)", () => {
  it("заглавията на картите са прави — курсивните п, т, и в Exo 2 четат като n, m, u", () => {
    const h2 = css.match(/:where\(#main-content\) h2 \{[^}]*\}/)[0];
    expect(h2).not.toMatch(/italic/);
    expect(home).not.toMatch(/font-wide italic text-\[13px\]/); // бутоните за периода („7 дни“)
  });
  it("острието остава в кутията — не опира в съседния бутон", () => {
    expect(css).toMatch(/content: ""; position: absolute; inset: 0 6px; z-index: -1;[^}]*skewX\(-12deg\)/);
  });
  it("призрачният бутон има черта в покой", () => {
    expect(css).toMatch(/\.cs-btn-ghost::before \{ box-shadow: inset 0 -1px 0/);
  });
  it("нищо в кабината не е под 12 px", () => {
    const cockpit = css.slice(css.indexOf("Кокпит — кабината"), css.indexOf("Landing hero"));
    const sizes = [...cockpit.matchAll(/font:[^;]*?(\d+(?:\.\d+)?)px\//g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(5);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  });
});

describe("подът и HUD-ът", () => {
  it("подът и маската му са растери на диска и са леки", () => {
    for (const f of ["floor.webp", "floor-mask.webp"]) {
      const floor = join(SRC, "..", "public", "tex", f);
      expect(existsSync(floor), f).toBe(true);
      expect(statSync(floor).size, f).toBeLessThan(24 * 1024);
    }
  });
  it("всеки ключ overview.hud.* / overview.console* в ServerHome съществува на всеки език", () => {
    const keys = [...new Set([...home.matchAll(/t\("(overview\.(?:hud|console)[\w.]*)"/g)].map((m) => m[1]))];
    expect(keys.length).toBeGreaterThanOrEqual(8);
    for (const [lang, dict] of Object.entries(DASHBOARD_LOCALES)) {
      for (const k of keys) expect(dict[k], `${lang}: ${k}`).toBeTruthy();
    }
  });
  it("статусът в опашката е и дума, не само цвят", () => {
    expect(home).toMatch(/t\(`status\.\$\{String\(tk\.status\)\.toLowerCase\(\)\}`\)/);
    expect(home).toMatch(/t\(`priority\.\$\{String\(tk\.priority\)\.toLowerCase\(\)\}`\)/);
  });
});
