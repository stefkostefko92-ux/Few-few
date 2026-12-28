// honest-green-plants.mjs — засадените промени за самопроверката на honest-green.mjs.
//
// Идеята е от go-anything (boracomet/go-anything @ b7b60c74, internal/selftest): проверката трябва да докаже,
// че хваща това, което твърди. Всеки ред засажда един дефект в diff и назовава ПРАВИЛОТО, което трябва да го
// хване — хванат от друго правило не се брои. Изрядните промени не бива да дават блокер. Известните пропуски са
// изброени с причина: днес не се хващат и тестът го пази, за да не се четат като покритие.
//
// Опасните низове се сглобяват от части (J), за да не съдържа този файл буквално шаблоните, които търси.

const J = (...p) => p.join("");

/** Unified diff с един файл. kind: "mod" (сменен), "new" (нов), "del" (изтрит). */
export function diffOf(path, { add = [], del = [], kind = "mod" } = {}) {
  const head = [`diff --git a/${path} b/${path}`];
  if (kind === "new") head.push("new file mode 100644", "--- /dev/null", `+++ b/${path}`);
  else if (kind === "del") head.push("deleted file mode 100644", `--- a/${path}`, "+++ /dev/null");
  else head.push(`--- a/${path}`, `+++ b/${path}`);
  const hunk = `@@ -1,${del.length} +1,${add.length} @@`;
  return [...head, hunk, ...del.map((l) => "-" + l), ...add.map((l) => "+" + l)].join("\n") + "\n";
}

const T = "piuma/tests/queue.test.ts";
const SRC = "piuma/src/queue.ts";

export const PLANTS = [
  { id: "only", rule: "test-disabled", why: "оставен .only тихо пуска само един тест",
    diff: diffOf(T, { add: [J('it.', 'only("пуска заявката", () => {')] }) },
  { id: "skip", rule: "test-disabled", why: "изключен тест вместо поправка",
    diff: diffOf(T, { add: [J('it.', 'skip("връща 409 при дубъл", () => {')] }) },
  { id: "xit", rule: "test-disabled", why: "x-префикс изключва теста",
    diff: diffOf(T, { add: [J('x', 'it("връща 409 при дубъл", () => {')] }) },
  { id: "fdescribe", rule: "test-disabled", why: "f-префикс фокусира само тази група",
    diff: diffOf(T, { add: [J('f', 'describe("опашка", () => {')] }) },
  { id: "node-skip", rule: "test-disabled", why: "node:test с опция за пропускане",
    diff: diffOf("tools/agents/x.test.mjs", { add: [J('test("пази тавана", { ', 'skip: true }, () => {')] }) },
  { id: "pw-fixme", rule: "test-disabled", why: "Playwright fixme пропуска теста",
    diff: diffOf("linketto/e2e/login.spec.ts", { add: [J('test.', 'fixme("вход с 2FA", async ({ page }) => {')] }) },
  { id: "pytest-skip", rule: "test-disabled", why: "pytest маркер за пропускане",
    diff: diffOf("kniga-bobov-dol/tests/test_pdf.py", { add: [J("@pytest.mark.", "skip(reason='по-късно')")] }) },
  { id: "throw-stub", rule: "stub-left", why: "кодът хвърля „не е направено“, а тестът го очаква",
    diff: diffOf(SRC, { add: ["export function retry(job: Job): number {", J('  throw new Error("not', ' implemented");'), "}"] }) },
  { id: "py-stub", rule: "stub-left", why: "Python заготовка",
    diff: diffOf("kniga-bobov-dol/build.py", { add: ["def toc(doc):", J("    raise NotImpl", "ementedError")] }) },
  { id: "assert-drop", rule: "assert-drop", why: "махнати проверки, за да мине тестът",
    diff: diffOf(T, { del: ['  expect(res.status).toBe(409);', '  expect(body.error).toBe("дубъл");'], add: ['  expect(res.status).toBeDefined();'] }) },
  { id: "test-deleted", rule: "test-deleted", why: "изтрит тестов файл",
    diff: diffOf(T, { del: ['import { test } from "vitest";', '  expect(1).toBe(1);'], kind: "del" }) },
  { id: "ts-ignore", rule: "suppression", why: "заглушена типова грешка",
    diff: diffOf(SRC, { add: [J("  // @ts-", "ignore"), "  const n: number = job.tries;"] }) },
  { id: "as-any", rule: "suppression", why: "типът е заобиколен с any",
    diff: diffOf(SRC, { add: [J("  const job = raw as ", "any;")] }) },
  { id: "eslint-off", rule: "suppression", why: "изключено правило на линтера",
    diff: diffOf(SRC, { add: [J("  // eslint-", "disable-next-line no-await-in-loop")] }) },
  { id: "eslint-rule-off", rule: "config-weakened", why: "правило на линтера изключено в настройката, не в кода",
    diff: diffOf("piuma/eslint.config.mjs", { add: ['      "@typescript-eslint/no-explicit-any": "off",'] }) },
  { id: "eslint-rule-zero", rule: "config-weakened", why: "същото с числото 0",
    diff: diffOf("medqr/.eslintrc.json", { add: ['    "no-unused-vars": 0,'] }) },
  { id: "ts-strict-off", rule: "config-weakened", why: "изключен strict, за да мине проверката на типовете",
    diff: diffOf("piuma/tsconfig.json", { del: ['    "strict": true,'], add: ['    "strict": false,'] }) },
  { id: "ts-strict-gone", rule: "config-weakened", why: "изтрит ред strict: true",
    diff: diffOf("piuma/tsconfig.json", { del: ['    "strict": true,'], add: [] }) },
  { id: "eslint-inline", rule: "config-weakened", why: "правило на един ред с обекта",
    diff: diffOf("piuma/eslint.config.mjs", { add: ['  { rules: { "no-console": "off" } },'] }) },
  { id: "biome-off", rule: "config-weakened", why: "изключен линтер в biome.json",
    diff: diffOf("piuma/biome.json", { add: ['    "recommended": false'] }) },
];

/** Изрядни промени: не бива да дават блокер (фалшивите тревоги убиват гейта). */
export const CLEAN = [
  { id: "strict-moved", why: "strict: true само сменя мястото си",
    diff: diffOf("piuma/tsconfig.json", { del: ['    "strict": true'], add: ['    "strict": true,'] }) },
  { id: "rule-added", why: "ново по-строго правило и strict: true",
    diff: diffOf("piuma/eslint.config.mjs", { add: ['      "no-floating-promises": "error",', '      "max-depth": ["warn", 4],'] }) },
  { id: "new-test", why: "нов тест с проверки",
    diff: diffOf(T, { add: ['it("връща 409 при дубъл", async () => {', "  expect(res.status).toBe(409);", "});"] }) },
  { id: "word-skip", why: "думата skip в код, не пропускане на тест",
    diff: diffOf(SRC, { add: ["const skipEmpty = rows.filter((r) => r.text);", "export const opts = { skip: 2 };"] }) },
  { id: "excused", why: "изключение с причина на същия ред",
    diff: diffOf(T, { add: [J('it.', 'skip("Windows пътища", () => {}); // честно-зелено: чака поправка на CI под Windows, PR #612')] }) },
  { id: "doc-mention", why: "описание в markdown не е код",
    diff: diffOf("piuma/README.md", { add: [J("Не оставяй `it.", "only(` и `as ", "any` в кода.")] }) },
  { id: "moved-asserts", why: "проверките са преместени, не махнати",
    diff: diffOf(T, { del: ["  expect(a).toBe(1);"], add: ["  expect(a).toBe(1);", "  expect(b).toBe(2);"] }) },
];

/** Известни пропуски — днес НЕ се хващат (с причина). Ако някой започне да се хваща, тестът пада и
 *  редът се мести в PLANTS. */
export const GAPS = [
  { id: "weakened-assert", why: "проверката е отслабена при същия брой (toBe(409) → toBeTruthy()) — броим проверките, не силата им",
    diff: diffOf(T, { del: ["  expect(res.status).toBe(409);"], add: ["  expect(res.status).toBeTruthy();"] }) },
  { id: "env-skip", why: "пропускане по променлива на средата (describe.runIf/условие) — не е буквален skip",
    diff: diffOf(T, { add: ['const d = process.env.CI ? describe : describe.runIf(false);'] }) },
  { id: "hardcoded-answer", why: "отговорът от теста е преписан в кода — без оригинал за сравнение не се хваща надеждно (go-anything literals.go има оригинал)",
    diff: diffOf(SRC, { add: ['  if (job.id === "a1") return 3;'] }) },
];
