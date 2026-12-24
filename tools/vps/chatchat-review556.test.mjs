// Прегледът на #556 (VPS-аджията) върху деплоя на ChatChat — тестове първо.
//  1) блокер: staging и продукцията деляха образа `chatchat-app` → код и миграции от клон стигаха
//     до продукционната база при следващ `compose up` в продукцията;
//  2) запис „chatchat-staging ← клон“ в пазача на ref-а блокираше всеки пълен деплой от main;
//  3) `>>` към .env без нов ред в края залепваше новия ключ за последната променлива (паролата).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const fnOf = (src, name) => {
  const m = src.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}`, "m"));
  assert.ok(m, `функцията ${name} съществува`);
  return m[0];
};

test("образът на app/worker е параметър — staging не пише върху `chatchat-app`", () => {
  const compose = read("chatchat/docker-compose.yml");
  assert.doesNotMatch(compose, /^\s*image: chatchat-app\s*$/m, "буквален таг, общ за всички проекти");
  assert.equal((compose.match(/image: \$\{CHATCHAT_APP_IMAGE:-chatchat-app\}/g) || []).length, 2);
  const staging = read("chatchat/deploy/staging.sh");
  assert.match(staging, /CHATCHAT_APP_IMAGE=chatchat-staging-app/);
});

function checkProject(env) {
  const deploy = read("chatchat/deploy/deploy.sh");
  const script = [
    'fail(){ echo "FAIL $2"; exit "$1"; }',
    `env_value(){ case "$1" in COMPOSE_PROJECT_NAME) echo "\${NAMED:-}";; esac; }`,
    fnOf(deploy, "check_project"),
    'check_project && echo "OK image=${CHATCHAT_APP_IMAGE:-}"',
  ].join("\n");
  return spawnSync("bash", ["-c", script], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
}

test("check_project: staging с образа на продукцията → отказ", () => {
  const r = checkProject({ STAGING: "1", PROJECT: "chatchat-staging", NAMED: "chatchat-staging", SHARED: "/opt/few-few/shared/chatchat-staging" });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /FAIL .*образ/);
  const ok = checkProject({ STAGING: "1", PROJECT: "chatchat-staging", NAMED: "chatchat-staging", SHARED: "/opt/few-few/shared/chatchat-staging", CHATCHAT_APP_IMAGE: "chatchat-staging-app" });
  assert.equal(ok.status, 0, ok.stdout);
});

test("check_project: продукцията ползва само `chatchat-app` (наследена стойност не важи)", () => {
  const r = checkProject({ STAGING: "0", NAMED: "", CHATCHAT_APP_IMAGE: "chatchat-staging-app" });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /OK image=chatchat-app$/m);
});

test("пазачът на ref-а без PROJECTS прескача staging записите (пускат се само изрично)", () => {
  const src = read("deploy/fetch-deploy.sh");
  const dir = mkdtempSync(join(tmpdir(), "refguard-"));
  try {
    writeFileSync(join(dir, "chatchat-staging"), "claude/some-branch 2026-12-01T00:00:00Z\n");
    writeFileSync(join(dir, "nexus"), "main 2026-12-01T00:00:00Z\n");
    const script = [fnOf(src, "ref_key"), fnOf(src, "ref_guard_check"), "ref_guard_check && echo PASS"].join("\n");
    const r = spawnSync("bash", ["-c", script], { encoding: "utf8", env: { PATH: process.env.PATH, REF: "main", REF_STATE_DIR: dir } });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /PASS/);
    // изрично подаден staging с друг ref — пазачът пак пита
    const r2 = spawnSync("bash", ["-c", script], { encoding: "utf8", env: { PATH: process.env.PATH, REF: "main", REF_STATE_DIR: dir, PROJECTS: "chatchat-staging" } });
    assert.equal(r2.status, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("env_append: нов ключ не се залепва за последния ред без нов ред", () => {
  const deploy = read("chatchat/deploy/deploy.sh");
  const dir = mkdtempSync(join(tmpdir(), "envappend-"));
  try {
    const f = join(dir, ".env");
    writeFileSync(f, "POSTGRES_PASSWORD=secret");
    const r = spawnSync("bash", ["-c", `${fnOf(deploy, "env_append")}\nenv_append "${f}" "MFA_ENC_KEY=abc"\nenv_append "${f}" "SSO_KEK=def"`], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(f, "utf8"), "POSTGRES_PASSWORD=secret\nMFA_ENC_KEY=abc\nSSO_KEK=def\n");
  } finally { rmSync(dir, { recursive: true, force: true }); }
  for (const p of ["chatchat/deploy/deploy.sh", "chatchat/deploy/staging.sh"]) {
    assert.doesNotMatch(read(p), /printf [^\n]*>>\s*"\$(SHARED\/\.env|ENV_FILE)"/, `${p}: суров >> към .env`);
  }
});

test("nginx: файловете към разговорите (до 50 MB документ) не се режат на 1 MB — и в двата vhost-а", () => {
  for (const p of ["chatchat/deploy/nginx/chatchat.carbonstealth.eu.conf", "chatchat/deploy/nginx/staging-chatchat.carbonstealth.eu.conf"]) {
    const conf = read(p);
    const m = conf.match(/location \/api\/v1\/conversations\/ \{[^}]*client_max_body_size (\d+)m;/);
    assert.ok(m, `${p}: няма location за /api/v1/conversations/`);
    assert.ok(Number(m[1]) >= 50, `${p}: ${m[1]}m < 50m`);
  }
});
