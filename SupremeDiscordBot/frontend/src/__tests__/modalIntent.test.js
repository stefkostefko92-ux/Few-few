// frontend/src/__tests__/modalIntent.test.js
// Тестер (15.12.2026): „ако натиснеш извън прозореца, затваря всичко и почваш
// наново“ — редакторът на панела, каналите, ролите. Модалът затваряше при всеки
// клик по фона, без значение колко е попълнено.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { closeIntent } from "../components/modalIntent.js";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("closeIntent — кога модалът се затваря", () => {
  it("клик по фона затваря само модал БЕЗ полета за попълване", () => {
    expect(closeIntent({ via: "backdrop", hasFields: false, dirty: false })).toBe("close");
    expect(closeIntent({ via: "backdrop", hasFields: true, dirty: false })).toBe("keep");
    expect(closeIntent({ via: "backdrop", hasFields: true, dirty: true })).toBe("keep");
  });
  it("Escape затваря непроменен модал, а променен — пита преди да изхвърли", () => {
    expect(closeIntent({ via: "escape", hasFields: false, dirty: false })).toBe("close");
    expect(closeIntent({ via: "escape", hasFields: true, dirty: false })).toBe("close");
    expect(closeIntent({ via: "escape", hasFields: true, dirty: true })).toBe("confirm");
  });
  it("X и „Отказ“ са изрично решение — затварят винаги", () => {
    expect(closeIntent({ via: "button", hasFields: true, dirty: true })).toBe("close");
  });
});

describe("Modal.jsx ползва правилото", () => {
  const modal = src("../components/Modal.jsx");
  it("фонът и Escape минават през closeIntent, не викат onClose директно", () => {
    expect(modal).toMatch(/closeIntent\(\{\s*via,\s*hasFields,\s*dirty:\s*dirty\.current\s*\}\)/);
    expect(modal).toMatch(/e\.target === e\.currentTarget && e\.nativeEvent\.isTrusted\) tryClose\("backdrop"\)/);
    expect(modal).toMatch(/e\.key === "Escape"\)\s*\{[^}]*tryCloseRef\.current\("escape"\)/);
    expect(modal).not.toMatch(/e\.target === e\.currentTarget[^)]*\) onClose/);
  });
  it("промяната се засича по input/change в диалога и се нулира при отваряне", () => {
    expect(modal).toMatch(/onInputCapture=/);
    expect(modal).toMatch(/onChangeCapture=/);
    expect(modal).toMatch(/dirty\.current = false/);
  });
  it("Escape в избор (емоджи, канал, роля) затваря само избора, не редактора", () => {
    // Модалът — в bubble фаза и пропуска поет клавиш; изборите — в capture с preventDefault.
    expect(modal).toMatch(/addEventListener\("keydown", onKeyDown\);/);
    expect(modal).toMatch(/if \(e\.defaultPrevented \|\| !e\.isTrusted\) return;/);
    for (const f of ["EmojiPicker.jsx", "DiscordPicker.jsx"]) {
      const s = src(`../components/${f}`);
      expect(s, f).toMatch(/addEventListener\("keydown", onKey, true\)/);
      expect(s, f).toMatch(/e\.key [!=]== "Escape"[\s\S]{0,120}e\.preventDefault\(\)/);
    }
  });
  it("само човекът затваря редактора: синтетичен Escape/клик по фона (разширение) не го затваря", () => {
    // Собственикът, 15.12.2026: „When I click on add role it waits 1 second and automatically
    // closes“. scripts/mobile-proof.mjs показа, че синтетичен Escape затваряше целия редактор.
    expect(modal).toMatch(/e\.target === e\.currentTarget && e\.nativeEvent\.isTrusted/);
    for (const f of ["EmojiPicker.jsx", "DiscordPicker.jsx"]) {
      expect(src(`../components/${f}`), f).toMatch(/e\.key !== "Escape" \|\| !e\.isTrusted/);
    }
  });
  it("въпросът е преведен на всичките 8 езика", () => {
    expect(modal).toMatch(/t\("common\.discardChanges"\)/);
    for (const l of ["en", "bg", "de", "es", "fr", "it", "nl", "pl"]) {
      expect(src(`../i18n/dashboard/${l}.js`), l).toMatch(/"common\.discardChanges":\s*"[^"]{8,}"/);
    }
  });
});
