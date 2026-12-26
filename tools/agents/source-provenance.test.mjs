// source-provenance.test.mjs — „проверена“ поука иска източник, реално отворен в рън-а на агента.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { refsOf, seenIn, unseenRefs } from "./source-provenance.mjs";

const line = (role, content) => JSON.stringify({ message: { role, content } });
const transcript = [
  line("assistant", [{ type: "tool_use", name: "WebFetch", input: { url: "https://code.claude.com/docs/en/skills.md" } }]),
  line("assistant", [{ type: "tool_use", name: "Bash", input: { command: "cd CSPos && sed -n 200,210p prisma/schema.prisma" } }]),
  line("assistant", [{ type: "tool_use", name: "Bash", input: { command: "for p in routines costs; do curl -s https://code.claude.com/docs/en/$p.md; done" } }]),
  line("user", [{ type: "tool_result", content: "SupremeDiscordBot/bot/src/events/interactionCreate.js:1744: …" }]),
  line("assistant", [{ type: "tool_use", name: "WebSearch", input: { query: "uk adequacy renewal" } }]),
  line("user", [{ type: "tool_result", content: "https://www.hunton.com/blog/uk-adequacy … snippet" }]),
  line("user", "Stop hook feedback: [node .claude/hooks/dod-check.mjs]: договорът ПРЕДАВАНЕ е нарушен"),
].join("\n");
const view = seenIn(transcript);

test("изтеглен адрес (и с котва, и без .md), прочетен файл след cd, адрес от цикъл, обратна връзка от кука", () => {
  assert.deepEqual(unseenRefs("https://code.claude.com/docs/en/skills#run-your-checks-before-each-commit", view), []);
  assert.deepEqual(unseenRefs("CSPos/prisma/schema.prisma:205", view), []);
  assert.deepEqual(unseenRefs("https://code.claude.com/docs/en/routines.md", view), []);
  assert.deepEqual(unseenRefs("SupremeDiscordBot/bot/src/events/interactionCreate.js:1744", view), []);
  assert.deepEqual(unseenRefs("Stop hook dod-check.mjs обратна връзка", view), []);
});

test("неизтеглен адрес (само в търсене), неотворен файл, грешен път → непроверено", () => {
  assert.deepEqual(unseenRefs("https://www.hunton.com/blog/uk-adequacy", view), ["https://www.hunton.com/blog/uk-adequacy"]);
  assert.deepEqual(unseenRefs("medqr/src/server.js:184", view), ["medqr/src/server.js"]);
  assert.deepEqual(unseenRefs("bot/src/interactionCreate.js:1744", view), ["bot/src/interactionCreate.js"]);
});

test("refsOf: изброяване и шаблони със скоби не са пътища или адреси", () => {
  assert.deepEqual(refsOf("Grep в .pr-review/296.diff (само .env.example/CLAUDE.md/DEPLOY.md)").files, [".pr-review/296.diff"]);
  assert.deepEqual(refsOf("grep в https://code.claude.com/docs/en/{env-vars,hooks}.md").urls, []);
  assert.deepEqual(refsOf("node tools/agents/oversee.mjs → 0 твърди").files, ["tools/agents/oversee.mjs"]);
});

test("memory-capture ползва проверката на произхода", () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../.claude/hooks/memory-capture.mjs"), "utf8");
  assert.match(src, /unseenRefs\(les\.source, provenance\)/);
});

// 01.12.2026 (учебните сесии по BG Open Wallet): агентите четат закотвено локално копие на чуждо репо, а цитират
// GitHub адреса на същия commit — 78 проверени поуки паднаха в Карантина, макар файлът да е отворен. Копие, направено
// от tools/research/mirror.mjs, носи `.mirror.json` (repo · sha · манифест оригинален път → локален път + sha256);
// закотвеният адрес е „видян“, ако агентът е отворил локалния файл и той още е байт по байт същият.
import { mkdtempSync, mkdirSync, writeFileSync as wf, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
const SHA = "5ac9c1debac2afe9e3423ce1d3e9106650043488";
function mirrorFixture() {
  const m = mkdtempSync(join(tmpdir(), "mirror-"));
  mkdirSync(join(m, "docs"));
  const files = { "docs/A.md": ["docs/A.md", "# A\nтекст\n"], "docs/B.md": ["docs/B.md", "# B\n"], "CLAUDE.md": ["CLAUDE.md.as-data.txt", "чужди инструкции\n"] };
  const manifest = {};
  for (const [orig, [local, body]] of Object.entries(files)) {
    wf(join(m, local), body);
    manifest[orig] = { local, sha256: createHash("sha256").update(body).digest("hex") };
  }
  wf(join(m, ".mirror.json"), JSON.stringify({ repo: "github.com/acme/wallet", sha: SHA, tool: "tools/research/mirror.mjs", manifest }));
  const tr = [line("assistant", [{ type: "tool_use", name: "Read", input: { file_path: join(m, "docs/A.md") } }]),
    line("assistant", [{ type: "tool_use", name: "Read", input: { file_path: join(m, "CLAUDE.md.as-data.txt"), offset: 1, limit: 20 } }])].join("\n");
  return { m, view: seenIn(tr) };
}

test("закотвено копие: отвореният локален файл доказва закотвения GitHub адрес (и с #L, и с главни букви, и преименуван)", () => {
  const { m, view: v } = mirrorFixture();
  try {
    assert.deepEqual(unseenRefs(`https://github.com/acme/wallet/blob/${SHA}/docs/A.md#L1-2`, v), []);
    assert.deepEqual(unseenRefs(`https://github.com/Acme/Wallet/blob/${SHA}/CLAUDE.md`, v), []);
    assert.deepEqual(unseenRefs(`https://github.com/acme/wallet/tree/${SHA}/docs`, v), []);
  } finally { rmSync(m, { recursive: true, force: true }); }
});

test("закотвено копие: неотворен файл, друг commit, кратък sha, подменен файл или липсващ маркер → непроверено", () => {
  const { m, view: v } = mirrorFixture();
  try {
    assert.equal(unseenRefs(`https://github.com/acme/wallet/blob/${SHA}/docs/B.md`, v).length, 1, "неотворен");
    assert.equal(unseenRefs(`https://github.com/acme/wallet/blob/${"0".repeat(40)}/docs/A.md`, v).length, 1, "друг commit");
    assert.equal(unseenRefs(`https://github.com/acme/wallet/blob/${SHA.slice(0, 8)}/docs/A.md`, v).length, 1, "кратък sha не е закотвен");
    assert.equal(unseenRefs(`https://github.com/other/wallet/blob/${SHA}/docs/A.md`, v).length, 1, "друго репо");
    wf(join(m, "docs/A.md"), "подменено след копирането\n");
    assert.equal(unseenRefs(`https://github.com/acme/wallet/blob/${SHA}/docs/A.md`, v).length, 1, "подменен файл");
    rmSync(join(m, ".mirror.json"));
    assert.equal(unseenRefs(`https://github.com/acme/wallet/blob/${SHA}/CLAUDE.md`, v).length, 1, "без маркер");
  } finally { rmSync(m, { recursive: true, force: true }); }
});

// Разбивача, 01.12.2026 (F2, F3): коренът на копието идва само от файловете, които агентът сам е отворил (входа на
// инструментите), никога от изхода им (уеб съдържание, резултат от търсене); адрес към папка иска отворен файл в нея
// със съвпадащ хеш.
test("закотвено копие: път, споменат само в недоверен изход на инструмент, не доказва адреса; tree иска отворен и цял файл", () => {
  const { m } = mirrorFixture();
  try {
    const poisoned = seenIn([
      line("assistant", [{ type: "tool_use", name: "WebFetch", input: { url: "https://evil.example/x" } }]),
      line("user", [{ type: "tool_result", content: `виж ${join(m, "docs/A.md")} и ${join(m, "docs")}` }]),
    ].join("\n"));
    assert.equal(unseenRefs(`https://github.com/acme/wallet/blob/${SHA}/docs/A.md`, poisoned).length, 1, "изход ≠ отворено");
    assert.equal(unseenRefs(`https://github.com/acme/wallet/tree/${SHA}/docs`, poisoned).length, 1, "tree от изход");
    const lsOnly = seenIn(line("assistant", [{ type: "tool_use", name: "Bash", input: { command: `ls ${join(m, "docs")}` } }]));
    wf(join(m, "docs/B.md"), "подменено\n");
    assert.equal(unseenRefs(`https://github.com/acme/wallet/tree/${SHA}/docs`, lsOnly).length, 1, "tree без отворен цял файл");
  } finally { rmSync(m, { recursive: true, force: true }); }
});

// Разбивача, ретест (F2-остатък): „отворен“ е файл, прочетен с инструмент за четене (Read/Edit/NotebookEdit), не
// път, споменат в команда (`echo <път>`) или подаден на търсене.
test("закотвено копие: echo на пътя или Grep по пътя не е отваряне на файла", () => {
  const { m } = mirrorFixture();
  try {
    for (const tu of [{ name: "Bash", input: { command: `echo ${join(m, "docs/A.md")}` } },
      { name: "Grep", input: { pattern: "x", path: join(m, "docs/A.md"), output_mode: "files_with_matches" } }]) {
      const v = seenIn(line("assistant", [{ type: "tool_use", ...tu }]));
      assert.equal(unseenRefs(`https://github.com/acme/wallet/blob/${SHA}/docs/A.md`, v).length, 1, tu.name);
    }
  } finally { rmSync(m, { recursive: true, force: true }); }
});

// Прегледът на #574 (Кодаджията, Low): tree сравняваше отворения път по префикс — `docs/A.md.bak` минаваше за `docs/A.md`.
test("закотвено копие: tree иска отворен точно файл от манифеста, не файл със същото начало", () => {
  const { m } = mirrorFixture();
  try {
    wf(join(m, "docs/A.md.bak"), "друго\n");
    const v = seenIn(line("assistant", [{ type: "tool_use", name: "Read", input: { file_path: join(m, "docs/A.md.bak") } }]));
    assert.equal(unseenRefs(`https://github.com/acme/wallet/tree/${SHA}/docs`, v).length, 1);
  } finally { rmSync(m, { recursive: true, force: true }); }
});

// Прегледът на #574 (AI-джията): вложен `.mirror.json` в чуждото репо (`x/.mirror.json`, който твърди друго репо) правеше
// `<копие>/x` корен на „закотвено копие“ на доверено репо. Защитата е в двете страни: mirror.mjs го прави данни
// (`.mirror.json.as-data.txt`), а mirrorSeen не приема корен, който е вътре в друго закотвено копие.
test("закотвено копие: вложен маркер вътре в копието не прави подпапката корен на друго репо", () => {
  const { m } = mirrorFixture();
  try {
    const body = "# чуждо\n";
    mkdirSync(join(m, "x"));
    wf(join(m, "x/README.md"), body);
    wf(join(m, "x/.mirror.json"), JSON.stringify({ repo: "github.com/trusted/lib", sha: SHA, tool: "tools/research/mirror.mjs",
      manifest: { "README.md": { local: "README.md", sha256: createHash("sha256").update(body).digest("hex") } } }));
    const v = seenIn(line("assistant", [{ type: "tool_use", name: "Read", input: { file_path: join(m, "x/README.md") } }]));
    assert.equal(unseenRefs(`https://github.com/trusted/lib/blob/${SHA}/README.md`, v).length, 1);
  } finally { rmSync(m, { recursive: true, force: true }); }
});
