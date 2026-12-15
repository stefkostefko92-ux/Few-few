// autodeploy-as-user.test.mjs — командите като потребителя на продукта БЕЗ sudo (30.11.2026).
//
// Таблото (vps-dashboard.service) пуска autodeploy.sh с NoNewPrivileges=true. sudo на Debian 13
// (1.9.16) отказва под този флаг дори когато процесът вече е root: „sudo: The "no new privileges"
// flag is set, which prevents sudo from running as root.“ Деплоят на panev от таблото падаше на
// `sudo -u panev npm ci` и правеше откат, а по SSH минаваше. Затова скриптът ползва `as_user`
// (runuser — не е setuid, root само сваля правата си).
//
// Две проверки:
//   1) в изпълнимите редове на скрипта няма `sudo -u` — регресията е тиха (по SSH всичко минава);
//   2) истинският `as_user` под `setpriv --no-new-privs` сменя потребителя и чисти средата като
//      sudo (NODE_ENV от unit-а на таблото не стига до `npm ci`). Иска root, runuser и setpriv —
//      иначе се пропуска (на CI runner-ът не е root).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf8");
const fn = (name) => {
  const m = script.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}`, "m"));
  assert.ok(m, `функцията ${name} съществува`);
  return m[0];
};
const has = (cmd) => { try { execFileSync("sh", ["-c", `command -v ${cmd}`], { stdio: "ignore" }); return true; } catch { return false; } };
const canRun = process.getuid?.() === 0 && has("runuser") && has("setpriv") && has("getent");

test("autodeploy.sh не вика `sudo -u` (под NoNewPrivileges на таблото sudo отказва)", () => {
  const offenders = script.split("\n")
    .map((line, i) => ({ line, n: i + 1 }))
    .filter(({ line }) => !/^\s*#/.test(line))
    .filter(({ line }) => /(^|[\s;&|(!{])sudo\s+-u\b/.test(line.replace(/"[^"]*"/g, '""')));
  assert.deepEqual(offenders.map(({ n, line }) => `${n}: ${line.trim()}`), []);
});

const run = (body, env = {}) => execFileSync("setpriv", ["--no-new-privs", "bash", "-c", [
  "set -euo pipefail",
  'warn(){ echo "WARN $*"; }',
  fn("as_user"),
  body,
].join("\n")], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });

test("as_user сменя потребителя под no-new-privs и чисти средата като sudo", { skip: !canRun && "иска root + runuser + setpriv" }, () => {
  const out = run(
    `as_user nobody sh -c 'echo "uid=$(id -u) home=$HOME user=$USER node_env=\${NODE_ENV:-} leak=\${CSD_SELF_DEPLOY:-} path=$PATH"'`,
    { NODE_ENV: "production", CSD_SELF_DEPLOY: "1", LANG: "C.UTF-8" },
  ).trim();
  const home = execFileSync("getent", ["passwd", "nobody"], { encoding: "utf8" }).split(":")[5];
  assert.equal(out, `uid=${execFileSync("id", ["-u", "nobody"], { encoding: "utf8" }).trim()} home=${home} user=nobody node_env= leak= path=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`);
});

test("as_user пази работната директория и аргументите с интервали", { skip: !canRun && "иска root + runuser + setpriv" }, () => {
  const out = run(`cd /tmp && as_user nobody sh -c 'echo "$(pwd)|$1|$2"' _ "a b" "c'd"`).trim();
  assert.equal(out, "/tmp|a b|c'd");
});

test("as_user с непознат потребител връща 1 с причина, без да пуска командата", { skip: !canRun && "иска root + runuser + setpriv" }, () => {
  const out = run(`as_user няма-такъв-потребител echo RAN && echo OK || echo "RC=$?"`).trim();
  assert.equal(out, "WARN Няма системен потребител няма-такъв-потребител.\nRC=1");
});
