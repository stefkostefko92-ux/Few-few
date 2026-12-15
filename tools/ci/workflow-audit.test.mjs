// workflow-audit.test.mjs — SHA пинът носи коментар с версията (Конвейерът, учебната сесия по BG Open Wallet, 01.12.2026):
// пълният SHA пази от подвижен таг, а `# v4` до него го прави четим за човек и за Dependabot.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const TOOL = join(dirname(fileURLToPath(import.meta.url)), "workflow-audit.mjs");
const SHA = "11d5960a326750d5838078e36cf38b85af677262";
function rules(yml) {
  const d = mkdtempSync(join(tmpdir(), "wa-"));
  try {
    mkdirSync(join(d, ".github", "workflows"), { recursive: true });
    writeFileSync(join(d, ".github", "workflows", "x.yml"), yml);
    const r = spawnSync(process.execPath, [TOOL, d, "--json"], { encoding: "utf8" });
    return JSON.parse(r.stdout).findings.map((f) => f.rule);
  } finally { rmSync(d, { recursive: true, force: true }); }
}
const wf = (uses) => `name: x\non: push\npermissions:\n  contents: read\nconcurrency:\n  group: x\n  cancel-in-progress: true\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: ${uses}\n`;

test("SHA пин без коментар с версия → бележка; с `# v4` → чисто; таг → както досега", () => {
  assert.ok(rules(wf(`actions/checkout@${SHA}`)).includes("sha-pin-no-version"));
  assert.ok(!rules(wf(`actions/checkout@${SHA} # v4`)).includes("sha-pin-no-version"));
  assert.ok(!rules(wf(`actions/checkout@${SHA}  # v4.2.2`)).includes("sha-pin-no-version"));
  assert.ok(!rules(wf("actions/checkout@v4")).includes("sha-pin-no-version"), "таг не е SHA пин");
  assert.ok(!rules(wf("./local-action")).includes("sha-pin-no-version"));
});
