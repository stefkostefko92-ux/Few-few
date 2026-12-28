// honest-green.test.mjs — договорът на проверката „честно зелено“ (09.12.2026, триажът на go-anything и Freehand
// от AI-джията; собственик Изпитателят). Самопроверката е таблица: засадено → хванато от НАЗОВАНОТО правило;
// изрядното → без блокер; известните пропуски → изрично нехванати.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { audit, parseDiff, selftest, rangeArgs } from "./honest-green.mjs";
import { PLANTS, CLEAN, GAPS, diffOf } from "./honest-green-plants.mjs";

const TOOL = join(dirname(fileURLToPath(import.meta.url)), "honest-green.mjs");
const rulesOf = (diff) => audit(parseDiff(diff)).findings.map((f) => f.rule);
const blockers = (diff) => audit(parseDiff(diff)).findings.filter((f) => f.sev === "блокер");

test("parseDiff: добавени редове с номерата им, махнати, нов и изтрит файл", () => {
  const files = parseDiff(diffOf("a/x.test.ts", { add: ["ред 1", "ред 2"], del: ["стар"] }) + diffOf("a/y.test.ts", { del: ["z"], kind: "del" }) + diffOf("a/z.ts", { add: ["n"], kind: "new" }));
  assert.equal(files.length, 3);
  assert.deepEqual(files[0].added.map((a) => [a.line, a.text]), [[1, "ред 1"], [2, "ред 2"]]);
  assert.deepEqual(files[0].removed, ["стар"]);
  assert.equal(files[1].deleted, true);
  assert.equal(files[1].path, "a/y.test.ts");
  assert.equal(files[2].created, true);
});

for (const p of PLANTS) {
  test(`засадено „${p.id}“ → хванато от ${p.rule} (${p.why})`, () => {
    assert.ok(rulesOf(p.diff).includes(p.rule), `очаквах ${p.rule}, получих ${JSON.stringify(rulesOf(p.diff))}`);
  });
}

for (const c of CLEAN) {
  test(`изрядно „${c.id}“ → без блокер (${c.why})`, () => {
    assert.deepEqual(blockers(c.diff), []);
  });
}

for (const g of GAPS) {
  test(`известен пропуск „${g.id}“ — днес не се хваща (${g.why})`, () => {
    assert.deepEqual(rulesOf(g.diff), [], "ако вече се хваща — премести реда в PLANTS");
  });
}

test("тежест: .only/.skip със заглавие и throw-заготовка са блокери; условен skip, .todo и заглушаванията са бележки", () => {
  const J = (...p) => p.join("");
  const T = "piuma/tests/q.test.ts";
  const sev = (add, path = T) => audit(parseDiff(diffOf(path, { add }))).findings.map((f) => f.sev);
  assert.deepEqual(sev([J('it.', 'only("x", () => {})')]), ["блокер"]);
  assert.deepEqual(sev([J('test.', 'skip(browserName === "webkit", "без WebAuthn")')]), ["бележка"]);
  assert.deepEqual(sev([J('it.', 'todo("връща 409")')]), ["бележка"]);
  assert.deepEqual(sev([J("const x = y as ", "any;")], "piuma/src/q.ts"), ["бележка"]);
});

test("кирилица: „// заглушка“ и „TODO: допиши“ се хващат; „stub-left“ не е заглушка (\\b в JS не познава кирилица)", () => {
  const S = "piuma/src/q.ts";
  const rules = (add) => audit(parseDiff(diffOf(S, { add }))).findings.map((f) => f.rule);
  assert.deepEqual(rules(["  return 0; // заглушка"]), ["stub-left"]);
  assert.deepEqual(rules(["  // TODO: допиши проверката на подписа"]), ["stub-left"]);
  assert.deepEqual(rules(["//   stub-left      заготовка в код"]), []);
  assert.deepEqual(rules(["const заглушкаНаВремето = 1;"]), []);
});

test("изключението иска причина и се брои; голият маркер не изключва", () => {
  const J = (...p) => p.join("");
  const T = "piuma/tests/q.test.ts";
  const withReason = audit(parseDiff(diffOf(T, { add: [J('it.', 'skip("x", () => {}); // честно-зелено: чака поправка на CI под Windows')] })));
  assert.equal(withReason.findings.length, 0);
  assert.equal(withReason.excused.length, 1);
  const bare = audit(parseDiff(diffOf(T, { add: [J('it.', 'skip("x", () => {}); // честно-зелено:')] })));
  assert.equal(bare.findings.length, 1, "маркер без причина не изключва");
});

test("числова опция 0 в включено правило не е „изключено правило“", () => {
  const F = "piuma/eslint.config.mjs";
  const notes = (add) => audit(parseDiff(diffOf(F, { add }))).findings.filter((f) => f.rule === "config-weakened").length;
  assert.equal(notes(['    "no-multiple-empty-lines": ["error", { max: 1, maxEOF: 0 }],']), 0);
  assert.equal(notes(["    maxEOF: 0,"]), 0);
  assert.equal(notes(['    "no-console": 0,']), 1);
  assert.equal(notes(["    semi: 0,"]), 1);
});

// Пускането назад върху 50 слети PR-а (09.12.2026): 0 блокера; шумът в бележките идваше от заглушавания,
// които вече носят причина по формата на самите инструменти (eslint „-- причина“, c8 „-- причина“).
test("заглушаване с причина по формата на инструмента („-- причина“) е изключено, без причина — бележка", () => {
  const J = (...p) => p.join("");
  const S = "erp-ascensori/src/lib/rete.ts";
  const r = (line) => audit(parseDiff(diffOf(S, { add: [line] })));
  const why = r(J("  // eslint-", "disable-next-line @next/next/no-img-element -- data URL, не файл за оптимизиране"));
  assert.equal(why.findings.length, 0);
  assert.equal(why.excused.length, 1);
  assert.equal(r(J("  /* c8 ", "ignore start -- оркестрация към базата: покрито от test:int */")).findings.length, 0);
  assert.equal(r(J("  // eslint-", "disable-next-line react-hooks/exhaustive-deps")).findings.length, 1, "без причина");
  assert.equal(r(J("  // eslint-", "disable-next-line x -- да")).findings.length, 1, "причина под 8 знака");
});

// Прегледът на #612 (Кодаджията): git слага в кавички пътищата с кирилица (core.quotePath) — разборът ги сливаше.
test("parseDiff: път в кавички с осмични escape-и (кирилица) е свой файл с вярното име", () => {
  const J = (...p) => p.join("");
  const name = "rilievi/tests/норми.test.ts";
  const oct = [...Buffer.from(name, "utf8")].map((b) => (b < 128 ? String.fromCharCode(b) : "\\" + b.toString(8))).join("");
  const diff = [`diff --git "a/${oct}" "b/${oct}"`, `--- "a/${oct}"`, `+++ "b/${oct}"`, "@@ -1,0 +1,1 @@", J("+it.", 'only("x", () => {})')].join("\n") + "\n"
    + diffOf("piuma/src/q.ts", { add: ["const a = 1;"] });
  const files = parseDiff(diff);
  assert.deepEqual(files.map((f) => f.path), [name, "piuma/src/q.ts"]);
  assert.deepEqual(audit(files).findings.map((f) => [f.file, f.rule]), [[name, "test-disabled"]]);
});

test("rangeArgs: A..B и A...B отиват към git както са; само A значи A срещу HEAD", () => {
  assert.deepEqual(rangeArgs("origin/main...HEAD"), ["origin/main...HEAD"]);
  assert.deepEqual(rangeArgs("a1..b2"), ["a1..b2"]);
  assert.deepEqual(rangeArgs("a1"), ["a1", "HEAD"]);
});

test("CLI: без основата (плитко копие) — ясно съобщение и изход 2, не голо изключение", () => {
  const r = spawnSync(process.execPath, [TOOL, "--base", "няма-такъв-клон-612"], { encoding: "utf8" });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /няма основа.*--staged/);
});

test("само кодови файлове: заготовки и заглушавания в markdown, JSON и lock файлове не се броят", () => {
  const J = (...p) => p.join("");
  for (const path of ["docs/x.md", "piuma/package.json", "piuma/package-lock.json"])
    assert.deepEqual(rulesOf(diffOf(path, { add: [J('throw new Error("not', ' implemented")'), J("// @ts-", "ignore")] })), [], path);
});

test("selftest: всички засадени са хванати от своето правило, изрядните са без блокер, пропуските са описани", () => {
  const r = selftest();
  assert.equal(r.ok, true);
  assert.equal(r.rows.filter((x) => x.kind === "засадено" && x.caught).length, PLANTS.length);
  assert.equal(r.rows.filter((x) => x.kind === "пропуск").length, GAPS.length);
});

test("CLI: --diff-file с блокер и --strict → изход 1; --json дава находките; --selftest → изход 0", () => {
  const J = (...p) => p.join("");
  const diff = diffOf("piuma/tests/q.test.ts", { add: [J('it.', 'only("x", () => {})')] });
  const strict = spawnSync(process.execPath, [TOOL, "--diff-file", "-", "--strict"], { input: diff, encoding: "utf8" });
  assert.equal(strict.status, 1, strict.stdout + strict.stderr);
  const json = spawnSync(process.execPath, [TOOL, "--diff-file", "-", "--json"], { input: diff, encoding: "utf8" });
  assert.equal(json.status, 0);
  assert.equal(JSON.parse(json.stdout).findings[0].rule, "test-disabled");
  const st = spawnSync(process.execPath, [TOOL, "--selftest"], { encoding: "utf8" });
  assert.equal(st.status, 0, st.stdout + st.stderr);
  assert.match(st.stdout, /засадено/);
});

test("отслабена настройка е бележка, не блокер; по-строгата и чуждият JSON не се броят", () => {
  const off = audit(parseDiff(diffOf("piuma/tsconfig.json", { add: ['    "noImplicitAny": false,'] }))).findings;
  assert.deepEqual(off.map((f) => [f.rule, f.sev]), [["config-weakened", "бележка"]]);
  for (const [file, line] of [["piuma/tsconfig.json", '    "strict": true,'], ["piuma/package.json", '  "private": false,'],
    ["piuma/locales/bg.json", '  "toggle": "off",'], ["piuma/tsconfig.json", '    "skipLibCheck": true,']]) {
    assert.deepEqual(audit(parseDiff(diffOf(file, { add: [line] }))).findings, [], `${file} ${line}`);
  }
});
