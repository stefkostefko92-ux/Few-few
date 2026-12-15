// memory-to-main.test.mjs — поуките стигат до main до 2 дни (решение на собственика, 12.12.2026).
// Повод: след #572 (01.12) нов PR agents/memory → main не беше отворен и 129 записа с поуки стояха само в
// клона на паметта до 12.12; main и всичко, строено от него, изоставаше. Куката връща сесията веднъж.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { lagFrom } from "../../.claude/hooks/memory-to-main.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const HOOK = join(REPO, ".claude", "hooks", "memory-to-main.mjs");
const ENV = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const git = (cwd, ...a) => spawnSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, ...ENV } }).stdout.trim();
const L = (d, t) => `- **${d}:** ${t} _(verified; https://example.org/doc)_`;
const mem = (...lessons) => `# Памет\n\n## Проверени поуки (verified)\n\n${lessons.join("\n")}\n\n## Карантина\n`;
const TODAY = new Date().toISOString().slice(0, 10);

test("lagFrom: чакащи поуки над 2 дни → дължимо; по-нови или вече в main → не", () => {
  const old = L("2026-12-01", "старо правило за X");
  const fresh = L(TODAY, "ново правило за Y");
  const pairs = [{ file: "a.md", main: mem(), mem: mem(old, fresh) }];
  const r = lagFrom(pairs, "2026-12-12", 2);
  assert.equal(r.count, 2);
  assert.equal(r.oldest, "2026-12-01");
  assert.equal(r.due, true);
  assert.equal(lagFrom([{ file: "a.md", main: mem(), mem: mem(L("2026-12-11", "вчера")) }], "2026-12-12", 2).due, false, "1 ден не е изоставане");
  assert.equal(lagFrom([{ file: "a.md", main: mem(old), mem: mem(old) }], "2026-12-12", 2).count, 0, "вече в main");
  assert.equal(lagFrom([], "2026-12-12", 2).due, false);
});

// Прегледът на #616: „по-стара от 2 дни“ — точно 2 дни не е изоставане (Кодаджията); поука, махната нарочно
// от main (курирана), не е чакаща — иначе куката напомня до безкрай (AI-джията).
test("lagFrom: границата е строга; курирана в main поука (има я в общия предшественик) не чака", () => {
  assert.equal(lagFrom([{ file: "a.md", main: mem(), mem: mem(L("2026-12-10", "точно 2 дни")) }], "2026-12-12", 2).due, false);
  assert.equal(lagFrom([{ file: "a.md", main: mem(), mem: mem(L("2026-12-09", "3 дни")) }], "2026-12-12", 2).due, true);
  const cur = L("2026-11-01", "свалена при пресверка");
  assert.equal(lagFrom([{ file: "a.md", main: mem(), mem: mem(cur), base: mem(cur) }], "2026-12-12", 2).count, 0);
});

function fixture({ mainLessons, memLessons }) {
  const work = mkdtempSync(join(tmpdir(), "mem2main-"));
  const f = join(work, ".claude/agents/_memory/testagent.md");
  mkdirSync(dirname(f), { recursive: true });
  git(work, "init", "-q", "-b", "main");
  writeFileSync(f, mem(...mainLessons));
  git(work, "add", "-A"); git(work, "commit", "-q", "-m", "main");
  git(work, "update-ref", "refs/remotes/origin/main", git(work, "rev-parse", "HEAD"));
  git(work, "checkout", "-q", "-b", "mem");
  writeFileSync(f, mem(...memLessons));
  git(work, "add", "-A"); git(work, "commit", "-q", "-m", "памет");
  git(work, "update-ref", "refs/remotes/origin/agents/memory", git(work, "rev-parse", "HEAD"));
  git(work, "checkout", "-q", "main");
  return work;
}
const run = (cwd, payload = {}) => spawnSync(process.execPath, [HOOK], { input: JSON.stringify(payload), encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, STUDIOPULT: "" } });

test("куката: стари чакащи поуки → връща сесията веднъж (изход 2) с точните стъпки; повторно спиране → само напомняне", () => {
  const w = fixture({ mainLessons: [L("2026-11-20", "в main")], memLessons: [L("2026-11-20", "в main"), L("2026-12-01", "чака в паметта")] });
  try {
    const r = run(w);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, /1 поук/);
    assert.match(r.stderr, /2026-12-01/);
    assert.match(r.stderr, /gate\.mjs/);
    assert.match(r.stderr, /expectedHeadSha|sha=/);
    const again = run(w, { stop_hook_active: true });
    assert.equal(again.status, 0);
    assert.match(again.stdout, /⚠/);
  } finally { rmSync(w, { recursive: true, force: true }); }
});

test("куката: пресни поуки, всичко в main или без клон на паметта → мълчи (изход 0)", () => {
  const fresh = fixture({ mainLessons: [], memLessons: [L(TODAY, "днешна")] });
  const synced = fixture({ mainLessons: [L("2026-12-01", "x")], memLessons: [L("2026-12-01", "x")] });
  const bare = mkdtempSync(join(tmpdir(), "mem2main-none-"));
  git(bare, "init", "-q", "-b", "main");
  try {
    for (const w of [fresh, synced, bare]) {
      const r = run(w);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stderr.trim(), "");
    }
  } finally { for (const w of [fresh, synced, bare]) rmSync(w, { recursive: true, force: true }); }
});

test("регистрирана е в Stop и е махната от копията за оценка (съди главната сесия)", async () => {
  const { readFileSync } = await import("node:fs");
  const s = JSON.parse(readFileSync(join(REPO, ".claude", "settings.json"), "utf8"));
  assert.ok(s.hooks.Stop.flatMap((g) => g.hooks).some((h) => /memory-to-main\.mjs/.test(h.command)));
  const { ORCHESTRATOR_STOP_HOOKS } = await import("../agents/evals/live-run.mjs");
  assert.ok(ORCHESTRATOR_STOP_HOOKS.test("node .claude/hooks/memory-to-main.mjs"));
});
