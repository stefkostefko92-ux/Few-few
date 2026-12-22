// 3.19.0 — правилата за въпросите при запис (lib/formQuestions.js, docs/AUDIT_319_SPEC.md Д2, Д15).
import { describe, it, expect } from "vitest";
import { changedPremiumFields, resolveBranches } from "../lib/formQuestions.js";

describe("changedPremiumFields", () => {
  const map = { cooldownSeconds: "x", acceptRoleIds: "x", branches: "x", validationRegex: "x" };
  it("изключените стойности не са премиум: 0, празно, {}, []", () => {
    expect(changedPremiumFields(null, { cooldownSeconds: 0, acceptRoleIds: [], branches: {}, validationRegex: "" }, map)).toEqual({});
    expect(changedPremiumFields({ cooldownSeconds: 300 }, { cooldownSeconds: 0 }, map)).toEqual({});
  });
  it("включена или сменена стойност се връща, непроменената — не", () => {
    expect(changedPremiumFields(null, { cooldownSeconds: 5 }, map)).toEqual({ cooldownSeconds: 5 });
    expect(changedPremiumFields({ cooldownSeconds: 5 }, { cooldownSeconds: 5 }, map)).toEqual({});
    expect(changedPremiumFields({ cooldownSeconds: 5 }, { cooldownSeconds: 6 }, map)).toEqual({ cooldownSeconds: 6 });
  });
  it("намаляването е изключване: махнато разклонение или роля минава, добавено или пренасочено — не", () => {
    const now = { branches: { Да: "b", Не: "c" }, acceptRoleIds: ["1", "2"] };
    expect(changedPremiumFields(now, { branches: { Не: "c" }, acceptRoleIds: ["2"] }, map)).toEqual({});
    expect(changedPremiumFields(now, { branches: { Не: "b" } }, map)).toEqual({ branches: { Не: "b" } });
    expect(changedPremiumFields(now, { acceptRoleIds: ["2", "3"] }, map)).toEqual({ acceptRoleIds: ["2", "3"] });
  });
  it("редът на ключовете в jsonb не е промяна", () => {
    expect(changedPremiumFields({ branches: { b: "2", a: "1" } }, { branches: { a: "1", b: "2" } }, map)).toEqual({});
  });
});

describe("resolveBranches", () => {
  const sel = (o) => ({ type: "SELECT", choices: ["Да", "Не"], ...o });
  it("цел по ID и по временен ID", () => {
    const r = resolveBranches([sel({ id: "a", branches: { Да: "c", Не: "new-1" } }), { id: "b" }, { id: "c" }, { tempId: "new-1" }]);
    expect(r).toEqual({ ok: true, targets: [{ Да: 2, Не: 3 }, {}, {}, {}] });
  });
  it("нагоре или към себе си → грешка с позицията на въпроса", () => {
    expect(resolveBranches([{ id: "a" }, sel({ id: "b", branches: { Да: "a" } })])).toEqual({ ok: false, index: 1 });
    expect(resolveBranches([sel({ id: "a", branches: { Да: "a" } }), { id: "b" }])).toEqual({ ok: false, index: 0 });
  });
  it("изтрита цел, чужда форма и махната опция отпадат", () => {
    expect(resolveBranches([sel({ id: "a", branches: { Да: "чуждо", Може: "b" } }), { id: "b" }])).toEqual({ ok: true, targets: [{}, {}] });
  });
  it("опция над 100 знака се пази отрязана — така идва и отговорът от Discord", () => {
    const long = "я".repeat(140);
    const r = resolveBranches([sel({ choices: [long], branches: { [long]: "b" } }), { id: "b" }]);
    expect(r.targets[0]).toEqual({ ["я".repeat(100)]: 1 });
  });
});
