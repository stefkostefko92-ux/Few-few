// frontend/src/__tests__/applicationAnswers3185.test.js
// 3.18.5 — „транскриптите на кандидатурите вече не показват отговорите“ (собственикът, 17.12.2026).
// Отговорите се пазят по ID на въпроса. Таблото губеше ID-тата при „Запази“ (formToState ги
// изпускаше) и бекендът пресъздаваше въпросите с нови ID-та → „No answer“ навсякъде.
//
// Критерии:
//  Т1. Редакторът на формата пази ID-то на всеки съществуващ въпрос и го праща при запис.
//  Т2. Страницата с кандидатурите показва и отговорите без текущ въпрос (повредените отпреди 3.18.5)
//      в отделен раздел, вместо да ги скрива; маркерът на DSR изтриване не е отговор.
//  Т3. Заглавието на раздела е преведено на всичките 8 езика на таблото.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { answerRows, answerText } from "../utils/answerRows.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = (p) => readFileSync(join(here, "..", p), "utf8");
const LANGS = ["bg", "en", "de", "es", "fr", "it", "nl", "pl"];

describe("Т1 — редакторът пази ID-тата на въпросите", () => {
  it("formToState копира q.id, а handleSubmit го праща (…q)", () => {
    const page = src("pages/FormsPage.jsx");
    const toState = page.slice(page.indexOf("function formToState"), page.indexOf("const defaultForm"));
    expect(toState).toMatch(/questions:\s*f\.questions\.map\(\(q\)\s*=>\s*\(\{\s*id:\s*q\.id,/);
    const submit = page.slice(page.indexOf("const handleSubmit"), page.indexOf("const addQuestion"));
    expect(submit).toMatch(/questions:\s*form\.questions\.map\(\(\{\s*_choicesText,\s*choices:\s*_c,\s*\.\.\.q\s*\}\)/);
    expect(submit).toMatch(/\.\.\.q,/);
  });
});

describe("Т2 — answerRows", () => {
  const qs = [{ id: "a", label: "Име" }, { id: "b", label: "Възраст" }];

  it("текущите въпроси с отговора им; липсващ → празно", () => {
    const { rows, orphans } = answerRows(qs, { a: "Иван" });
    expect(rows).toEqual([{ id: "a", label: "Име", answer: "Иван" }, { id: "b", label: "Възраст", answer: "" }]);
    expect(orphans).toEqual([]);
  });

  it("отговори по ID-та без въпрос → orphans, по реда на подаване", () => {
    const { rows, orphans } = answerRows(qs, { old1: "Иван", a: "Петър", old2: "24" });
    expect(rows[0].answer).toBe("Петър");
    expect(orphans).toEqual(["Иван", "24"]);
  });

  it("маркерът [erased] и празните стойности не са отговори", () => {
    expect(answerRows(qs, { "[erased]": true }).orphans).toEqual([]);
    expect(answerRows(qs, { x: "", y: "   ", z: null, w: { o: 1 } }).orphans).toEqual([]);
  });

  it("списък (MULTI_SELECT) → със запетаи; число → текст; неотворими отговори (null) → без срив", () => {
    expect(answerText(["A", "B"])).toBe("A, B");
    expect(answerText(24)).toBe("24");
    expect(answerRows(qs, null)).toEqual({ rows: [{ id: "a", label: "Име", answer: "" }, { id: "b", label: "Възраст", answer: "" }], orphans: [] });
    expect(answerRows(undefined, { k: "v" })).toEqual({ rows: [], orphans: ["v"] });
  });

  it("ApplicationsPage рендерира през answerRows и показва раздела apps.orphanAnswers", () => {
    const page = src("pages/ApplicationsPage.jsx");
    expect(page).toMatch(/import \{ answerRows \} from "\.\.\/utils\/answerRows(\.js)?";/);
    expect(page).toMatch(/answerRows\(/);
    expect(page).toMatch(/t\("apps\.orphanAnswers"\)/);
    expect(page).not.toMatch(/answers\[q\.id\]/);
  });
});

describe("Т3 — преводи", () => {
  it.each(LANGS)("%s има apps.orphanAnswers", async (lang) => {
    const mod = await import(`../i18n/dashboard/${lang}.js`);
    const dict = mod.default || mod[lang] || Object.values(mod)[0];
    expect(typeof dict["apps.orphanAnswers"]).toBe("string");
    expect(dict["apps.orphanAnswers"].trim().length).toBeGreaterThan(10);
  });
});
