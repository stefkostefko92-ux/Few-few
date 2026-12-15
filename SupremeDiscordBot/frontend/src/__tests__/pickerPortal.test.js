// frontend/src/__tests__/pickerPortal.test.js
// Собственикът (15.12.2026): „Whenever I try to select a role the thing in the
// screenshot comes out.“ Това е „Something went wrong“ с
// `NotFoundError: Failed to execute 'removeChild' on 'Node'`.
//
// Рамките на грешката сочат триенето на портала: React вика
// `document.body.removeChild(списъка)`, а нещо в браузъра на човека (разширение)
// вече е преместило списъка. В чист Chromium със същия билд грешката я няма.
//
// Договорът тук е структурен. Истинското доказателство е в браузър:
// scripts/mobile-proof.mjs мести списъка като чуждо разширение. Срещу стария код
// пада с точно тази грешка, срещу новия минава.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const picker = src("../components/DiscordPicker.jsx");
const proof = src("../../scripts/mobile-proof.mjs");

describe("падащият списък с роли оцелява чужда намеса в DOM", () => {
  it("порталът е в наша кутия, никога директно в document.body", () => {
    expect(picker).not.toMatch(/createPortal\([\s\S]*?,\s*document\.body\s*,?\s*\)/);
    expect(picker).toMatch(/const host = usePortalHost\(\)/);
    expect(picker).toMatch(/,\s*host,\s*\)\}/);
    // Кутията се маха с remove(), не с removeChild от родител, който може да е друг.
    expect(picker).toMatch(/return \(\) => host\.remove\(\);/);
  });

  it("кутията е в документа, преди списъкът да се покаже (autoFocus на търсачката)", () => {
    // Закача се при монтиране на полето ([host]), не при отваряне ([open]).
    expect(picker).toMatch(/document\.body\.appendChild\(host\);[\s\S]{0,60}\}, \[host\]\);/);
  });

  it("грешка при триенето на списъка се хваща от предпазител, не сваля редактора", () => {
    expect(picker).toMatch(/class DropdownBoundary extends Component/);
    expect(picker).toMatch(/static getDerivedStateFromError\(\)/);
    // Предпазителят обвива точно портала и се подменя (нов ключ) след грешка.
    expect(picker).toMatch(/<DropdownBoundary key=\{guardKey\} onFail=\{onDropdownFail\}>\s*\{open && pos && host && createPortal\(/);
    expect(picker).toMatch(/setGuardKey\(\(k\) => k \+ 1\)/);
    // Преместеният възел се маха, където и да е — React вече е нулирал listRef.
    expect(picker).toMatch(/lastListRef\.current\?\.remove\(\)/);
  });

  it("клик в списъка, попаднал в shadow DOM, не се брои за клик извън него", () => {
    expect(picker).toMatch(/e\.composedPath\?\.\(\)/);
  });

  it("браузърното доказателство мести списъка като чуждо разширение", () => {
    expect(proof).toMatch(/data-mp-foreign-extension/);
    expect(proof).toMatch(/редакторът оцелява, когато чуждо разширение премести списъка с роли/);
    expect(proof).toMatch(/списъкът с роли се отваря пак след това/);
  });
});
