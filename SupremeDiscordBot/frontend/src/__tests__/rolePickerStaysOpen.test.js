// frontend/src/__tests__/rolePickerStaysOpen.test.js
// Собственикът, 15.12.2026, два доклада за един и същ избор на роля:
//   1. 3.9.0: „Whenever I try to select a role the thing in the screenshot comes out.“
//      — „Something went wrong“, `NotFoundError: Failed to execute 'removeChild' on 'Node'`.
//   2. 3.10.0: „When I click on add role it waits 1 second and automatically closes.
//      Fix once and for all the issue with the roles“.
//
// В чист Chromium нито едното не се възпроизвежда (scripts/mobile-proof.mjs, десктоп и
// телефон, с превод на страницата, клавиатура и преместен възел). Значи затваря нещо в
// браузъра на човека. Затова договорът е: списъкът се затваря САМО от действие на човека.
// Махнато е всичко, през което нещо външно може да го затвори или да го изгуби:
//   • портал в <body> (външен код го мести → React не може да го махне → срив/затваряне);
//   • предпазител, който затваря списъка при грешка (така 3.9.1 превърна срива в затваряне);
//   • синтетични събития (разширение пуска mousedown/Escape) — затварят само истинските;
//   • <label> около полето — кликът върху текста на етикета се препраща към първия бутон
//     вътре (махаше първата роля или затваряше списъка);
//   • неуспешно фоново обновяване на каталога — подменяше работещия списък с текстово поле.
// Истинското доказателство е в браузър: scripts/mobile-proof.mjs (редакторът на форма).
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SRC = new URL("../", import.meta.url).pathname;
const src = (p) => readFileSync(join(SRC, p), "utf8");
const picker = src("components/DiscordPicker.jsx");
const proof = readFileSync(new URL("../../scripts/mobile-proof.mjs", import.meta.url), "utf8");
const roleSelect = picker.slice(picker.indexOf("export function DiscordRoleSelect"));

function jsxFiles(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== "__tests__") out.push(...jsxFiles(p)); }
    else if (n.endsWith(".jsx")) out.push(p);
  }
  return out;
}

describe("списъкът с роли се затваря само от човека", () => {
  it("без портал: списъкът е в собствената кутия на полето, под бутона", () => {
    expect(picker).not.toMatch(/createPortal/);
    expect(picker).not.toMatch(/usePortalHost|data-picker-host|document\.body\.appendChild/);
    expect(roleSelect).toMatch(/<div ref=\{boxRef\}[\s\S]*\{open && \(\s*<div\s+ref=\{listRef\}[\s\S]*data-picker-list=""/);
  });

  it("никакъв предпазител не затваря списъка при грешка", () => {
    expect(picker).not.toMatch(/DropdownBoundary|getDerivedStateFromError|componentDidCatch/);
  });

  it("клик извън и Escape затварят само при истинско събитие (isTrusted)", () => {
    expect(roleSelect).toMatch(/const onDoc = \(e\) => \{\s*if \(!e\.isTrusted\) return;/);
    expect(roleSelect).toMatch(/if \(e\.key !== "Escape" \|\| !e\.isTrusted\) return;/);
    // capture: вътрешен stopPropagation не може да скрие клик извън полето.
    expect(roleSelect).toMatch(/addEventListener\("mousedown", onDoc, true\)/);
    // Клик в списъка, попаднал в shadow DOM, не е клик извън него.
    expect(roleSelect).toMatch(/e\.composedPath\?\.\(\)/);
  });

  it("неуспешно фоново обновяване НЕ подменя работещия списък с текстово поле", () => {
    expect(roleSelect).toMatch(/if \(!roles && \(isError \|\| !isLoading\)\)/);
    expect(roleSelect).not.toMatch(/if \(isError \|\| \(!isLoading && !roles\)\)/);
  });

  it("на телефон търсачката не вдига клавиатурата сама", () => {
    expect(roleSelect).toMatch(/autoFocus=\{finePointer\}/);
    expect(roleSelect).toMatch(/matchMedia\?\.\("\(pointer: fine\)"\)/);
  });

  it("преводачът на браузъра не пипа имената на ролите", () => {
    expect(roleSelect).toMatch(/translate="no"/);
  });

  it("никое поле с роли не е вътре в <label>", () => {
    const bad = [];
    for (const f of jsxFiles(SRC)) {
      const s = readFileSync(f, "utf8");
      for (const m of s.matchAll(/<DiscordRoleSelect/g)) {
        const before = s.slice(0, m.index);
        if (before.lastIndexOf("<label") > before.lastIndexOf("</label>")) {
          bad.push(`${f.slice(SRC.length)}:${before.split("\n").length}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("всяко поле с роли е наименувано за екранен четец", () => {
    for (const f of jsxFiles(SRC)) {
      const s = readFileSync(f, "utf8");
      for (const m of s.matchAll(/<DiscordRoleSelect\b[^>]*?\/>/gs)) {
        expect(m[0], `${f.slice(SRC.length)}: ${m[0].slice(0, 80)}`).toMatch(/labelId=|ariaLabel=/);
      }
    }
    expect(roleSelect).toMatch(/aria-labelledby=\{labelId \|\| undefined\}/);
  });

  it("браузърното доказателство: стои отворен, оцелява превод и синтетични събития", () => {
    expect(proof).toMatch(/списъкът с роли стои отворен след 2,5 s/);
    expect(proof).toMatch(/синтетичен mousedown и Escape не затварят списъка/);
    expect(proof).toMatch(/списъкът оцелява превод на страницата/);
    expect(proof).toMatch(/истински клик извън списъка го затваря/);
    expect(proof).toMatch(/Escape затваря само списъка, не редактора/);
    expect(proof).toMatch(/клик върху името на полето не маха роля/);
  });
});
