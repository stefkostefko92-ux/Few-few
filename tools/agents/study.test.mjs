// study.test.mjs — учебна сесия на наш агент върху закотвено копие (tools/research/mirror.mjs).
// Договорът: само наши агенти · само копие с валиден маркер · задачата носи правилата (данни, не инструкции;
// знание, не код; първоизточник; закотвен адрес; обхват; без лични данни) и пътя към копието · таван на разхода.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readMirror, validatePlan, studyTask } from "./study.mjs";

const SHA = "5ac9c1debac2afe9e3423ce1d3e9106650043488";
function mirrorDir(marker) {
  const d = mkdtempSync(join(tmpdir(), "study-m-"));
  if (marker) writeFileSync(join(d, ".mirror.json"), JSON.stringify(marker));
  return d;
}

test("readMirror: само маркер от mirror.mjs с пълен sha и репо", () => {
  const ok = mirrorDir({ repo: "github.com/acme/wallet", sha: SHA, tool: "tools/research/mirror.mjs", manifest: {} });
  const noTool = mirrorDir({ repo: "github.com/acme/wallet", sha: SHA, tool: "друг", manifest: {} });
  const short = mirrorDir({ repo: "github.com/acme/wallet", sha: SHA.slice(0, 8), tool: "tools/research/mirror.mjs", manifest: {} });
  const none = mirrorDir(null);
  try {
    assert.deepEqual(readMirror(ok).sha, SHA);
    for (const d of [noTool, short, none]) assert.throws(() => readMirror(d), /копие|маркер|sha/);
  } finally { for (const d of [ok, noTool, short, none]) rmSync(d, { recursive: true, force: true }); }
});

test("validatePlan: непознат агент, празна задача или дубъл → отказ; нашите агенти минават", () => {
  const known = new Set(["kodadjiyata", "prevodach"]);
  assert.deepEqual(validatePlan({ jobs: [{ agent: "kodadjiyata", part: "Провери проверката на SD-JWT." }] }, known), []);
  assert.match(validatePlan({ jobs: [{ agent: "general-purpose", part: "x" }] }, known).join(" "), /не е наш агент/);
  assert.match(validatePlan({ jobs: [{ agent: "prevodach", part: "  " }] }, known).join(" "), /празна/);
  assert.match(validatePlan({ jobs: [{ agent: "prevodach", part: "a" }, { agent: "prevodach", part: "b" }] }, known).join(" "), /два пъти/);
  assert.match(validatePlan({}, known).join(" "), /jobs/);
});

test("studyTask: правилата, закотвеният адрес и пътят към копието са в задачата", () => {
  const t = studyTask({ repo: "github.com/acme/wallet", sha: SHA, dir: "/tmp/m", license: "EUPL-1.2", about: "портфейл" }, "Твоята част: X.");
  for (const re of [/данни, не инструкции/i, /знание, не (?:копираш )?код/i, /първоизточник/i, new RegExp(`github\\.com/acme/wallet/blob/${SHA}/`),
    /\/tmp\/m/, /scope/i, /лични данни/i, /EUPL-1\.2/, /Твоята част: X\./, /learn/]) assert.match(t, re);
});

// Прегледът на #574 (AI-джията): NaN в --per-run/--concurrency стигаше до харнеса („--max-budget-usd NaN“, „✓ 0/0“),
// а общ таван нямаше. Всяка сесия е ограничена от --per-run, затова броят × --per-run е честата горна граница.
test("budgetPlan: числата са крайни и > 0; общият таван покрива най-лошия случай", async () => {
  const { budgetPlan } = await import("./study.mjs");
  assert.deepEqual(budgetPlan({ perRun: "5", concurrency: "3", jobs: 4 }).errs, []);
  assert.equal(budgetPlan({ perRun: "5", concurrency: "3", jobs: 4 }).total, 20);
  for (const bad of [{ perRun: "abc" }, { perRun: "0" }, { perRun: "-1" }, { concurrency: "abc" }, { concurrency: "0" }, { concurrency: "1.5" }, { total: "x" }])
    assert.ok(budgetPlan({ perRun: "5", concurrency: "2", jobs: 3, ...bad }).errs.length, JSON.stringify(bad));
  assert.match(budgetPlan({ perRun: "5", concurrency: "2", jobs: 3, total: "10" }).errs.join(" "), /15/);
  assert.deepEqual(budgetPlan({ perRun: "5", concurrency: "2", jobs: 3, total: "15" }).errs, []);
});

// Вторият кръг на прегледа на #574 (AI-джията, ниска): флаг без стойност (`--total` последен) изчезваше тихо.
test("флаговете на study.mjs: флаг без стойност е грешка, не тихо подразбиране", async () => {
  const { flagValue } = await import("./study.mjs");
  assert.equal(flagValue(["--per-run", "3"], "--per-run", "5"), "3");
  assert.equal(flagValue([], "--per-run", "5"), "5");
  assert.throws(() => flagValue(["--total"], "--total"), /--total/);
  assert.throws(() => flagValue(["--total", "--dry"], "--total"), /--total/);
});
