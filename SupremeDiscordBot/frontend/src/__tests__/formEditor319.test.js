// frontend/src/__tests__/formEditor319.test.js
// 3.19.0 (docs/AUDIT_319_SPEC.md, Д15) — разклоненията и проверката на отговора се рекламираха, но в
// таблото нямаше как да се настроят. Тук: правилата на редактора като чисти функции + че страницата ги
// ползва. Поведението в истински браузър е в scripts/mobile-proof.mjs.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  newQuestion, questionRef, choiceOptions, branchTargets, setBranch, renameChoice, dropQuestion,
  questionPayload, saveErrorOf,
} from "../utils/formEditor.js";
import { answerRows } from "../utils/answerRows.js";
import { resolveBranches } from "../../../backend/src/lib/formQuestions.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = (p) => readFileSync(join(here, "..", p), "utf8");
const LANGS = ["en", "bg", "de", "es", "fr", "it", "nl", "pl"];
const q = (over) => ({ ...newQuestion(), label: "Q", ...over });
const select = (over) => q({ type: "SELECT", _choicesText: "Да\nНе", ...over });

describe("Д15.1/Д15.2 — накъде може да води един отговор", () => {
  it("целите са само въпросите по-долу, по ID или временно име", () => {
    const list = [q({ id: "a", label: "Първи" }), select({ id: "b" }), q({ id: "c", label: "Трети" }), q({ label: "Нов" })];
    const targets = branchTargets(list, 1);
    expect(targets).toEqual([
      { ref: "c", number: 3, label: "Трети" },
      { ref: list[3].tempId, number: 4, label: "Нов" },
    ]);
    expect(branchTargets(list, 3)).toEqual([]);
  });

  it("опциите са както ги показва Discord: без празни, без повторени, до 25 по 100 знака", () => {
    expect(choiceOptions(" Да \n\nНе\nДа")).toEqual(["Да", "Не"]);
    expect(choiceOptions("x".repeat(140))[0]).toHaveLength(100);
    expect(choiceOptions(Array.from({ length: 30 }, (_, i) => `o${i}`).join("\n"))).toHaveLength(25);
  });

  it("избор на цел и връщане към „следващия подред“", () => {
    const b = setBranch(select({ id: "b" }), "Да", "c");
    expect(b.branches).toEqual({ Да: "c" });
    expect(setBranch(b, "Да", "").branches).toEqual({});
  });
});

describe("Д15.3 — нов въпрос е цел още при първото „Запази“", () => {
  it("всеки нов въпрос има различно временно име; записаният — собственото си ID", () => {
    const [a, b] = [newQuestion(), newQuestion()];
    expect(a.tempId).toBeTruthy();
    expect(a.tempId).not.toBe(b.tempId);
    expect(questionRef(a)).toBe(a.tempId);
    expect(questionRef({ id: "real", tempId: "t" })).toBe("real");
  });

  it("заявката носи tempId и бекендът намира целта", () => {
    const target = q({ label: "Нов" });
    const payload = questionPayload([setBranch(select({}), "Да", target.tempId), target]);
    expect(payload[0].branches).toEqual({ Да: target.tempId });
    expect(resolveBranches(payload)).toEqual({ ok: true, targets: [{ Да: 1 }, {}] });
  });
});

describe("Д15.4 — нищо не остава да виси", () => {
  it("изтрит въпрос маха разклоненията към себе си", () => {
    const list = [setBranch(setBranch(select({ id: "a" }), "Да", "b"), "Не", "c"), q({ id: "b" }), q({ id: "c" })];
    const left = dropQuestion(list, 1);
    expect(left.map((x) => x.id)).toEqual(["a", "c"]);
    expect(left[0].branches).toEqual({ Не: "c" });
  });

  it("преименувана опция пази целта си; махната я губи при запис", () => {
    const base = setBranch(select({ id: "a" }), "Да", "b");
    const renamed = renameChoice(base, "Да!\nНе");
    expect(renamed.branches).toEqual({ "Да!": "b" });
    const [p] = questionPayload([renameChoice(base, "Не"), q({ id: "b" })]);
    expect(p.branches).toEqual({});
  });

  it("преименуване буква по буква, с временно празен ред, пак пази целта", () => {
    let x = setBranch(select({ id: "a" }), "Да", "b");
    for (const text of ["Д\nНе", "\nНе", "О\nНе", "Ок\nНе"]) x = renameChoice(x, text);
    expect(questionPayload([x, q({ id: "b" })])[0].branches).toEqual({ Ок: "b" });
  });

  it("редът на друга опция не краде чужда цел", () => {
    const x = renameChoice(setBranch(select({ id: "a" }), "Да", "b"), "Да\nДа2");
    expect(x.branches).toEqual({ Да: "b" });
  });

  it("смяна на вида: разклоненията отиват само за един избор, шаблонът — само за писан отговор", () => {
    const text = q({ id: "a", type: "SHORT_TEXT", _choicesText: "Да", branches: { Да: "b" }, validationRegex: "^\\d+$", validationMessage: "Само цифри" });
    const [p] = questionPayload([text, q({ id: "b" })]);
    expect(p).toMatchObject({ branches: {}, choices: [], validationRegex: "^\\d+$", validationMessage: "Само цифри" });
    const [s] = questionPayload([{ ...text, type: "SELECT" }, q({ id: "b" })]);
    expect(s).toMatchObject({ branches: { Да: "b" }, choices: ["Да"], validationRegex: null, validationMessage: null });
  });

  it("съобщение без шаблон не се праща — не би се показало никога", () => {
    expect(questionPayload([q({ validationMessage: "x" })])[0]).toMatchObject({ validationRegex: null, validationMessage: null });
  });
});

describe("Д15.5 — грешката стои до полето", () => {
  it("отговорът 400 се свързва с въпроса си", () => {
    const err = (data, status = 400) => ({ response: { status, data } });
    expect(saveErrorOf(err({ code: "INVALID_REGEX", question: 2, error: "x" }))).toEqual({ index: 2, code: "INVALID_REGEX" });
    expect(saveErrorOf(err({ code: "INVALID_BRANCH", question: 0 }))).toEqual({ index: 0, code: "INVALID_BRANCH" });
    expect(saveErrorOf(err({ code: "INVALID_LENGTH", question: 1 }))).toEqual({ index: 1, code: "INVALID_LENGTH" });
    expect(saveErrorOf(err({ error: "друго" }))).toBeNull();
    expect(saveErrorOf(new Error("мрежа"))).toBeNull();
  });
});

describe("Д15.7 — стара форма се записва без промяна", () => {
  it("разклонения по ID минават, каквито са", () => {
    const list = [select({ id: "a", branches: { Да: "c" } }), q({ id: "b" }), q({ id: "c" })];
    expect(questionPayload(list)[0].branches).toEqual({ Да: "c" });
  });
});

describe("Д5 — таблото показва въпросите, на които човекът е отговорил", () => {
  it("снимката е пред текущите въпроси; празна снимка → текущите", () => {
    const now = [{ id: "a", label: "Нов текст" }];
    const snap = [{ id: "a", label: "Стар текст" }, { id: "b", label: "Изтрит въпрос" }];
    expect(answerRows(now, { a: "1", b: "2" }, snap)).toEqual({
      rows: [{ id: "a", label: "Стар текст", answer: "1" }, { id: "b", label: "Изтрит въпрос", answer: "2" }], orphans: [],
    });
    expect(answerRows(now, { a: "1" }, null).rows[0].label).toBe("Нов текст");
    expect(answerRows(now, { a: "1" }, []).rows[0].label).toBe("Нов текст");
  });

  it("страницата с кандидатурите подава снимката", () => {
    expect(src("pages/ApplicationsPage.jsx")).toMatch(/answerRows\(fullApp\?\.form\?\.questions,\s*fullApp\?\.answers,\s*fullApp\?\.questionSnapshot\)/);
  });
});

describe("Страницата ползва правилата, а текстовете са на 8 езика", () => {
  const KEYS = [
    "forms.branch.title", "forms.branch.aria", "forms.branch.next", "forms.branch.noTargets", "forms.branch.invalid", "forms.lengthInvalid",
    "forms.check.pattern", "forms.check.message", "forms.check.messagePh", "forms.check.invalid", "forms.check.unsafe",
    "help.forms.qBranch", "help.forms.qPattern", "help.forms.qPatternMessage", "help.forms.qChoices",
  ];
  const dict = Object.fromEntries(LANGS.map((l) => [l, src(`i18n/dashboard/${l}.js`)]));
  const valueOf = (l, k) => dict[l].match(new RegExp(`"${k.replace(/\./g, "\\.")}":\\s*"((?:[^"\\\\]|\\\\.)*)"`))?.[1];

  it.each(LANGS)("%s: всички ключове са налице и преведени", (l) => {
    for (const k of KEYS) {
      expect(valueOf(l, k), `${l}: ${k}`).toBeTruthy();
      if (l !== "en") expect(valueOf(l, k), `${l}: ${k} е на английски`).not.toBe(valueOf("en", k));
    }
    expect(valueOf(l, "forms.branch.aria")).toContain("{choice}");
  });

  it("подсказката за опциите вече не праща към настройка „след създаването“", () => {
    expect(valueOf("bg", "help.forms.qChoices")).not.toMatch(/след като формата е създадена/);
    expect(valueOf("en", "help.forms.qChoices")).not.toMatch(/after the form is created/);
  });

  it("FormsPage: редакторът на въпроса е вграден, грешката от записа отваря точния въпрос, Free е заключен", () => {
    const page = src("pages/FormsPage.jsx");
    expect(page).toMatch(/questions:\s*questionPayload\(form\.questions\)/);
    expect(page).toMatch(/saveErrorOf\(/);
    const rules = src("components/QuestionRules.jsx");
    expect(rules).toMatch(/disabled=\{!isPremium\}/);
    expect(rules).toMatch(/role="alert"/);
    expect(rules).toMatch(/aria-invalid/);
  });
});
