// autodeploy-supreme-env-release.test.mjs — ВСЕКИ release носи .env файловете на Supreme
// (реален инцидент, 17.12.2026).
//
// autodeploy.sh пренасяше четирите .env САМО в deploy_supreme, тоест само в release-а,
// който деплойва Supreme. Пробег за друг продукт (PROJECTS без SupremeDiscordBot) местеше
// `current` към release, в който SupremeDiscordBot/ няма .env → всичко, което ползва
// COMPOSE_DIR=/opt/few-few/current/SupremeDiscordBot (дневният криптиран бекъп
// supreme-backup.service, restore-drill, restore-postgres, smoke), падаше на
// „required variable POSTGRES_PASSWORD is missing a value“.
//
// Тестът е ИЗПЪЛНИМ: реже от истинския скрипт главния поток от цикъла по проекти до
// преместването на `current` и го пуска с bash върху временна файлова система
// (deploy_* са заглушки). Заглушката на ok() проверява файловете В МОМЕНТА на
// „current → …“ — current никога не бива да сочи Supreme папка без .env.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, statSync, lstatSync, rmSync,
  readlinkSync, symlinkSync, chmodSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf8");
const FN = "supreme_env_into_release";

// Функцията може да липсва (червената фаза) — тогава потокът се пуска без нея и пада
// по ПОВЕДЕНИЕ (липсващи файлове при смяната на current), не по регулярен израз.
function fnOpt(name) {
  const m = script.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}`, "m"));
  return m ? m[0] : "";
}

// Главният поток: първият `for p in $PROJECTS; do` (цикълът по проекти) … края на блока за current.
const flow = (() => {
  const start = script.indexOf("\nfor p in $PROJECTS; do\n");
  const cur = /^only_staging=1\n[\s\S]*?^fi\n/m.exec(script);
  assert.ok(start > 0 && cur && cur.index > start, "цикълът по проекти и блокът за current съществуват");
  return script.slice(start, cur.index + cur[0].length);
})();

const FILES = [".env", "backend/.env", "bot/.env", "frontend/.env"];
const mode = (p) => (statSync(p).mode & 0o777).toString(8);

function seed(dir, files = FILES, stamp = "shared") {
  for (const f of files) {
    mkdirSync(join(dir, dirname(f)), { recursive: true });
    writeFileSync(join(dir, f), `KEY=${stamp}-${f}\n`, { mode: 0o600 });
  }
}

function layout({ shared = true, supremeInArchive = true } = {}) {
  const base = mkdtempSync(join(tmpdir(), "autodeploy-supreme-rel-"));
  const releases = join(base, "releases");
  const old = join(releases, "20261217-065840", "Few-few-main");
  const src = join(releases, "20261217-130236", "Few-few-main");
  mkdirSync(join(old, "adblock"), { recursive: true });
  mkdirSync(join(src, "adblock"), { recursive: true });
  const sup = join(src, "SupremeDiscordBot");
  if (supremeInArchive) {
    for (const d of ["backend", "bot", "frontend"]) {
      mkdirSync(join(sup, d), { recursive: true });
      writeFileSync(join(sup, d, ".env.example"), "KEY=\n");
    }
    writeFileSync(join(sup, ".env.example"), "KEY=\n");
  }
  const sharedDir = join(base, "shared", "SupremeDiscordBot");
  if (shared) seed(sharedDir);
  const current = join(base, "current");
  symlinkSync(old, current);
  return { base, releases, old, src, sup, shared: sharedDir, current };
}

// Пуска потока. `extra` — bash, който се вмъква СЛЕД дефинициите (напр. заглушка на cp).
function runFlow(L, projects, { extra = "", supremeStub = "" } = {}) {
  const prog = [
    "set -euo pipefail",
    `SRC="${L.src}"`,
    `CURRENT_LINK="${L.current}"`,
    `RELEASES_DIR="${L.releases}"`,
    `SUPREME_ENV_DIR="${L.shared}"`,
    'SUPREME_ENV_FILES=".env backend/.env bot/.env frontend/.env"',
    `PROJECTS="${projects}"`,
    "deploy_failed=0",
    'log(){ echo "LOG $*"; }; warn(){ echo "WARN $*"; }; die(){ echo "DIE $*"; exit 1; }',
    // В момента на смяната на current: има ли ги файловете?
    'ok(){ echo "OK $*"; case "$*" in "current → "*) for f in $SUPREME_ENV_FILES; do if [ -f "$SRC/SupremeDiscordBot/$f" ]; then echo "AT_SWITCH has $f"; else echo "AT_SWITCH missing $f"; fi; done ;; esac; }',
    "deploy_adblock(){ echo STUB_ADBLOCK; }",
    supremeStub || "deploy_supreme(){ echo STUB_SUPREME; }",
    fnOpt(FN),
    extra,
    flow,
    'echo "END rc=0 failed=$deploy_failed"',
  ].join("\n");
  const r = spawnSync("bash", ["-c", prog], { encoding: "utf8" });
  return { ...r, out: (r.stdout || "") + (r.stderr || "") };
}

// Пуска само функцията.
function runFn(L, dir, extra = "") {
  const prog = [
    "set -euo pipefail",
    `SUPREME_ENV_DIR="${L.shared}"`,
    'SUPREME_ENV_FILES=".env backend/.env bot/.env frontend/.env"',
    'ok(){ echo "OK $*"; }; warn(){ echo "WARN $*"; }; log(){ echo "LOG $*"; }',
    fnOpt(FN),
    extra,
    `${FN} "${dir}"`,
    'echo "rc=$?"',
  ].join("\n");
  const r = spawnSync("bash", ["-c", prog], { encoding: "utf8" });
  return { ...r, out: (r.stdout || "") + (r.stderr || "") };
}

const withL = (opts, fnc) => { const L = layout(opts); try { fnc(L); } finally { rmSync(L.base, { recursive: true, force: true }); } };

// ── К1 ───────────────────────────────────────────────────────────────────────
test("К1: пробег БЕЗ SupremeDiscordBot → release-ът получава четирите .env (600, като shared) ПРЕДИ current да се премести", () => withL({}, (L) => {
  const r = runFlow(L, "adblock");
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /STUB_ADBLOCK/);
  assert.doesNotMatch(r.out, /STUB_SUPREME/, "Supreme не се деплойва в този пробег");
  for (const f of FILES) {
    assert.match(r.out, new RegExp(`AT_SWITCH has ${f.replace(".", "\\.")}\\n`), `${f} е на място в момента на смяната на current`);
    const p = join(L.sup, f);
    assert.ok(existsSync(p), `${f} е пренесен`);
    assert.equal(mode(p), "600", `${f} е 600`);
    assert.equal(readFileSync(p, "utf8"), readFileSync(join(L.shared, f), "utf8"), `${f} е идентичен с shared`);
  }
  assert.equal(readlinkSync(L.current), L.src, "current е преместен към новия release");
}));

// ── К2 ───────────────────────────────────────────────────────────────────────
test("К2: съществуващ файл в release-а НЕ се презаписва; липсващ в shared → пропуска само него", () => withL({}, (L) => {
  writeFileSync(join(L.sup, "bot", ".env"), "KEY=release-own\n", { mode: 0o600 });
  rmSync(join(L.shared, "frontend", ".env"));
  const r = runFn(L, L.sup);
  assert.match(r.out, /rc=0/, r.out);
  assert.equal(readFileSync(join(L.sup, "bot", ".env"), "utf8"), "KEY=release-own\n", "своят файл на release-а остава");
  assert.ok(!existsSync(join(L.sup, "frontend", ".env")), "липсващият в shared не се измисля");
  assert.equal(readFileSync(join(L.sup, ".env"), "utf8"), "KEY=shared-.env\n");
  assert.equal(readFileSync(join(L.sup, "backend", ".env"), "utf8"), "KEY=shared-backend/.env\n");
}));

test("К2: липсващ shared изобщо → тихо нищо, пробегът минава и current се мести", () => withL({ shared: false }, (L) => {
  const r = runFlow(L, "adblock");
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /END rc=0 failed=0/);
  assert.doesNotMatch(r.out, /WARN/, "без шум, когато shared го няма");
  for (const f of FILES) assert.ok(!existsSync(join(L.sup, f)), `${f} не се създава`);
  assert.equal(readlinkSync(L.current), L.src);
}));

test("К2: провал на копирането (заглушен cp) НЕ проваля пробега на друг продукт (set -euo pipefail)", () => withL({}, (L) => {
  const r = runFlow(L, "adblock", { extra: "cp(){ return 1; }" });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /END rc=0 failed=0/);
  assert.match(r.out, /WARN Supreme: не пренесох/, "провалът се вижда като предупреждение");
  assert.equal(readlinkSync(L.current), L.src, "current пак се мести — провалът е само предупреждение");
}));

test("К2: архив без SupremeDiscordBot/ → нищо не се създава, пробегът минава", () => withL({ supremeInArchive: false }, (L) => {
  const r = runFlow(L, "adblock");
  assert.equal(r.status, 0, r.out);
  assert.ok(!existsSync(L.sup), "папката на Supreme не се измисля");
}));

test("К2/К3: symlink на мястото на .env в release-а не се следва (нито се презаписва целта)", () => withL({}, (L) => {
  const outside = join(L.base, "outside.txt");
  writeFileSync(outside, "ORIGINAL\n");
  symlinkSync(outside, join(L.sup, ".env"));
  const dangling = join(L.base, "nowhere.txt");
  symlinkSync(dangling, join(L.sup, "bot", ".env"));
  const r = runFn(L, L.sup);
  assert.match(r.out, /rc=0/, r.out);
  assert.equal(readFileSync(outside, "utf8"), "ORIGINAL\n");
  assert.ok(lstatSync(join(L.sup, ".env")).isSymbolicLink());
  assert.ok(!existsSync(dangling), "висящ symlink не се следва към нов файл");
}));

// ── К3 ───────────────────────────────────────────────────────────────────────
test("К3: не печата съдържание; не разхлабва права; не създава липсваща подпапка", () => withL({}, (L) => {
  for (const f of FILES) { writeFileSync(join(L.shared, f), `KEY=SECRETVALUE-${f}\n`); chmodSync(join(L.shared, f), 0o644); }
  rmSync(join(L.sup, "frontend"), { recursive: true });
  chmodSync(L.sup, 0o750);
  chmodSync(join(L.sup, "backend"), 0o700);
  const r = runFn(L, L.sup);
  assert.match(r.out, /rc=0/, r.out);
  assert.doesNotMatch(r.out, /SECRETVALUE/, "никакво съдържание в изхода");
  for (const f of [".env", "backend/.env", "bot/.env"]) assert.equal(mode(join(L.sup, f)), "600", `${f} е 600, дори shared да е по-отворен`);
  assert.ok(!existsSync(join(L.sup, "frontend")), "липсваща подпапка не се създава");
  assert.equal(mode(L.sup), "750", "папката не се отваря");
  assert.equal(mode(join(L.sup, "backend")), "700", "подпапката не се отваря");
}));

// ── К4 ───────────────────────────────────────────────────────────────────────
test("К4: пробег СЪС Supreme — deploy_supreme заварва release-а както досега (сам пренася и проверява)", () => withL({}, (L) => {
  const stub = 'deploy_supreme(){ local f; for f in $SUPREME_ENV_FILES; do [ -f "$SRC/SupremeDiscordBot/$f" ] && echo "PREEMPTED $f"; done; echo STUB_SUPREME; }';
  const r = runFlow(L, "SupremeDiscordBot adblock", { supremeStub: stub });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /STUB_SUPREME/);
  assert.doesNotMatch(r.out, /PREEMPTED/, "пренасянето за всеки release идва СЛЕД цикъла — не изпреварва deploy_supreme");
}));

test("К4: провален пробег → current не се мести (както досега)", () => withL({}, (L) => {
  const r = runFlow(L, "adblock", { extra: "deploy_adblock(){ deploy_failed=1; }" });
  assert.equal(r.status, 0, r.out);
  assert.equal(readlinkSync(L.current), L.old);
}));

test("статично: извикването е след цикъла по проекти, преди смяната на current, и не може да провали пробега", () => {
  assert.ok(fnOpt(FN), `функцията ${FN} съществува в autodeploy.sh`);
  const callRe = new RegExp(`^${FN} "\\$SRC/SupremeDiscordBot" \\|\\| warn `, "m");
  const call = callRe.exec(script);
  assert.ok(call, "извикване с || warn (никога не проваля друг продукт)");
  const loopAt = script.indexOf("\nfor p in $PROJECTS; do\n");
  const switchAt = script.indexOf('ln -sfn "$SRC" "$CURRENT_LINK"');
  assert.ok(call.index > loopAt && call.index < switchAt);
});
