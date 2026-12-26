// autodeploy-supreme-dump.test.mjs — снимката на базата на Supreme преди деплой е КРИПТИРАНА и живее
// най-много 30 дни (DPA §5.1: „30-day retention, encrypted at rest“), 2026-12-16.
//
// Преди: supreme_pre_deploy_dump пишеше явен `pre-deploy-<TS>.dump` и пазеше последните 5 ПО БРОЙ — на
// рядко обновяван сервиз снимка оставаше месеци, некриптирана. Тестът е ИЗПЪЛНИМ: реже реалната функция
// от deploy/autodeploy.sh и я пуска с bash върху временна папка; docker е заглушен (пише фикстурата като
// изход на pg_dump), gpg е истинският (с временен GNUPGHOME), за да докажем, че файлът се отваря със
// същата парола като дневния бекъп. Последният тест пуска SupremeDiscordBot/deploy/backup-postgres.sh,
// защото задържането трябва да тече и без деплой (дневният таймер).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, statSync, readdirSync, utimesSync, symlinkSync,
} from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf8");
const fn = (name) => {
  const m = script.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}`, "m"));
  assert.ok(m, `функцията ${name} съществува`);
  return m[0];
};
const GPG = spawnSync("bash", ["-c", "command -v gpg"], { encoding: "utf8" }).stdout.trim();
const TS = "20261216-120000";
const DAY = 24 * 3600 * 1000;
const bases = [];
after(() => {
  for (const b of bases) {
    spawnSync("gpgconf", ["--homedir", join(b, "gnupg"), "--kill", "all"]);
    rmSync(b, { recursive: true, force: true });
  }
});

// Валиден pg_dump custom формат започва с магията PGDMP; останалото е несвиваем пълнеж над прага 1024 B
// (повторяем текст gpg/zlib свива до ~200 B и дневният скрипт с право го отхвърля като празен дъмп).
const GOOD = "PGDMP" + "ИЗМИСЛЕНИ-ДАННИ-ЗА-ТЕСТ " + randomBytes(3000).toString("hex");
const BROKEN = "НЕ-Е-ДЪМП " + randomBytes(3000).toString("hex");
// Почва с PGDMP, но е под 1024 B след декриптиране — pg_dump, умрял веднага след заглавието.
const TINY = "PGDMP" + randomBytes(50).toString("hex");

function layout({ running = true, dump = GOOD, dumpRc = 0, pass = "тестова-парола-" + "x".repeat(20) } = {}) {
  const base = mkdtempSync(join(tmpdir(), "supreme-dump-"));
  bases.push(base);
  const L = { base, backups: join(base, "backups"), bin: join(base, "bin"), gnupg: join(base, "gnupg"),
    pass: join(base, "pass"), fixture: join(base, "fixture"), log: join(base, "log.txt") };
  for (const p of [L.bin, L.gnupg]) mkdirSync(p, { recursive: true, mode: 0o700 });
  if (pass !== null) writeFileSync(L.pass, pass, { mode: 0o600 });
  writeFileSync(L.fixture, dump);
  // docker: ps → името на контейнера (или нищо); exec … printenv → празно (стойности по подразбиране);
  // exec … pg_dump → фикстурата на stdout (никога файл от наша страна) и кодът dumpRc.
  writeFileSync(join(L.bin, "docker"), [
    "#!/bin/sh",
    `echo "docker $*" >> "${L.log}"`,
    'case "$1" in',
    `  ps) ${running ? "echo supremebot_postgres" : ":"} ;;`,
    '  exec) case " $* " in',
    `      *" pg_dump "*) cat "${L.fixture}"; exit ${dumpRc} ;;`,
    "      *) : ;;",
    "    esac ;;",
    "esac",
    "",
  ].join("\n"), { mode: 0o755 });
  return L;
}

function run(L, { path } = {}) {
  const cfg = [
    "set -euo pipefail",
    `export PATH="${path ?? `${L.bin}:${process.env.PATH}`}"`,
    `export GNUPGHOME="${L.gnupg}"`,
    `SUPREME_BACKUP_DIR="${L.backups}"`, `SUPREME_BACKUP_PASS_FILE="${L.pass}"`, `TS="${TS}"`,
    `log(){ echo "LOG $*" >> "${L.log}"; }; ok(){ echo "OK $*" >> "${L.log}"; }; warn(){ echo "WARN $*" >> "${L.log}"; }`,
    fn("supreme_pre_deploy_dump"),
    "rc=0; supreme_pre_deploy_dump || rc=$?; echo \"RC $rc\" >> \"" + L.log + "\"",
  ].join("\n");
  execFileSync("bash", ["-c", cfg], { encoding: "utf8" });
  const log = existsSync(L.log) ? readFileSync(L.log, "utf8") : "";
  return { log, rc: Number(/RC (\d+)/.exec(log)?.[1]) };
}

const files = (L) => (existsSync(L.backups) ? readdirSync(L.backups).sort() : []);
const decrypt = (L, file) => execFileSync(GPG, ["--batch", "--quiet", "--pinentry-mode", "loopback", "--no-symkey-cache",
  "--passphrase-file", L.pass, "--decrypt", file], { env: { ...process.env, GNUPGHOME: L.gnupg } });
function aged(L, name, days) {
  mkdirSync(L.backups, { recursive: true, mode: 0o700 });
  const p = join(L.backups, name);
  writeFileSync(p, "стара снимка", { mode: 0o600 });
  const t = new Date(Date.now() - days * DAY);
  utimesSync(p, t, t);
  return p;
}

test("криптирана снимка `pre-deploy-<TS>.dump.gpg` (600), отваря се с паролата на дневния бекъп; явен файл няма", { skip: !GPG && "няма gpg" }, () => {
  const L = layout();
  const { log, rc } = run(L);
  assert.equal(rc, 0, log);
  assert.deepEqual(files(L), [`pre-deploy-${TS}.dump.gpg`], "само криптираният файл, без .dump и без .partial");
  const out = join(L.backups, `pre-deploy-${TS}.dump.gpg`);
  assert.equal(statSync(out).mode & 0o777, 0o600);
  assert.equal(statSync(L.backups).mode & 0o777, 0o700);
  const raw = readFileSync(out);
  assert.ok(!raw.includes(Buffer.from("PGDMP")) && !raw.includes(Buffer.from("ИЗМИСЛЕНИ")), "на диска няма явно съдържание");
  assert.equal(decrypt(L, out).toString("utf8"), GOOD, "декриптираното е байт по байт дъмпът");
  assert.match(log, /docker exec supremebot_postgres pg_dump -Fc --no-owner --no-acl -U bot discordbot/);
});

test("липсва файлът с паролата → return 1, ясна причина + командата за поправка, никакъв файл", () => {
  const L = layout({ pass: null });
  const { log, rc } = run(L);
  assert.equal(rc, 1, log);
  assert.deepEqual(files(L).filter((f) => f.startsWith("pre-deploy") || f.includes("partial")), []);
  assert.match(log, /WARN .*парола/);
  assert.match(log, /openssl rand -base64 48/);
  assert.doesNotMatch(log, /pg_dump/, "без парола не пускаме дъмп изобщо");
});

test("празен файл с паролата → return 1 без файл", () => {
  const L = layout({ pass: "" });
  const { log, rc } = run(L);
  assert.equal(rc, 1, log);
  assert.deepEqual(files(L), []);
  assert.match(log, /WARN .*празен/);
});

test("липсва gpg → return 1, командата за инсталиране, никакъв файл", () => {
  const L = layout();
  // PATH само с нужните инструменти — без gpg.
  const only = join(L.base, "only");
  mkdirSync(only);
  for (const t of ["bash", "sh", "grep", "tr", "mkdir", "chmod", "stat", "du", "awk", "find", "wc", "ls", "tail", "xargs", "rm", "mv", "head", "cat"]) {
    const p = spawnSync("bash", ["-c", `command -v ${t}`], { encoding: "utf8" }).stdout.trim();
    if (p) symlinkSync(p, join(only, t));
  }
  const { log, rc } = run(L, { path: `${L.bin}:${only}` });
  assert.equal(rc, 1, log);
  assert.deepEqual(files(L), []);
  assert.match(log, /WARN .*gpg/);
  assert.match(log, /apt-get install -y gnupg/);
});

test("pg_dump пада → return 1, без частичен файл", { skip: !GPG && "няма gpg" }, () => {
  const L = layout({ dumpRc: 1 });
  const { log, rc } = run(L);
  assert.equal(rc, 1, log);
  assert.deepEqual(files(L), []);
  assert.match(log, /WARN .*pg_dump/);
});

test("gpg пада по средата → return 1, без частичен файл", () => {
  const L = layout();
  // gpg заглушка: пише нещо в -o файла (като истинския, който пада по средата) и излиза с 2.
  writeFileSync(join(L.bin, "gpg"), '#!/bin/sh\nout=""; while [ $# -gt 0 ]; do [ "$1" = -o ] && out="$2"; shift; done\ncat >/dev/null\n[ -n "$out" ] && echo half > "$out"\nexit 2\n', { mode: 0o755 });
  const { log, rc } = run(L);
  assert.equal(rc, 1, log);
  assert.deepEqual(files(L), []);
  assert.match(log, /WARN .*pg_dump\/gpg/);
});

test("повреден дъмп (няма PGDMP след декриптиране) → return 1, без файл", { skip: !GPG && "няма gpg" }, () => {
  const L = layout({ dump: BROKEN });
  const { log, rc } = run(L);
  assert.equal(rc, 1, log);
  assert.deepEqual(files(L), []);
  assert.match(log, /WARN .*PGDMP/);
});

test("няма работещ supremebot_postgres (пръв деплой) → прескача, return 0, без файл и без нужда от парола", () => {
  const L = layout({ running: false, pass: null });
  const { log, rc } = run(L);
  assert.equal(rc, 0, log);
  assert.deepEqual(files(L), []);
  assert.match(log, /прескачам/);
});

test("задържане: по-старите от 30 дни .dump.gpg се трият, по-новите остават", { skip: !GPG && "няма gpg" }, () => {
  const L = layout();
  aged(L, "pre-deploy-20261101-000000.dump.gpg", 30.5);
  aged(L, "pre-deploy-20260901-000000.dump.gpg", 90);
  aged(L, "pre-deploy-20261118-000000.dump.gpg", 29);
  aged(L, "pre-deploy-20261210-000000.dump.gpg", 6);
  const { log, rc } = run(L);
  assert.equal(rc, 0, log);
  assert.deepEqual(files(L), [
    "pre-deploy-20261118-000000.dump.gpg", "pre-deploy-20261210-000000.dump.gpg", `pre-deploy-${TS}.dump.gpg`,
  ]);
});

test("задържане: най-много 5 криптирани снимки (новата + 4 най-нови)", { skip: !GPG && "няма gpg" }, () => {
  const L = layout();
  for (let i = 1; i <= 6; i++) aged(L, `pre-deploy-2026121${i}-000000.dump.gpg`, 7 - i); // 6..1 дни
  const { log, rc } = run(L);
  assert.equal(rc, 0, log);
  const left = files(L);
  assert.equal(left.length, 5, left.join(" "));
  assert.ok(left.includes(`pre-deploy-${TS}.dump.gpg`));
  for (const i of [1, 2]) assert.ok(!left.includes(`pre-deploy-2026121${i}-000000.dump.gpg`), `${i}: най-старата отпада`);
});

test("старите ЯВНИ снимки: над 30 дни се трият (задържането важи и за тях), по-новите — предупреждение с броя и командата", { skip: !GPG && "няма gpg" }, () => {
  const L = layout();
  aged(L, "pre-deploy-20260801-000000.dump", 120);
  aged(L, "pre-deploy-20261201-000000.dump", 15);
  aged(L, "pre-restore-20261205-000000.dump", 11);
  const { log, rc } = run(L);
  assert.equal(rc, 0, log);
  assert.ok(!files(L).includes("pre-deploy-20260801-000000.dump"), "явната на 120 дни е изтрита (старият код също ги ротираше)");
  for (const f of ["pre-deploy-20261201-000000.dump", "pre-restore-20261205-000000.dump"]) assert.ok(files(L).includes(f), f);
  assert.match(log, /WARN .*2 .*некриптиран/);
  assert.ok(log.includes(`rm -f ${L.backups}/pre-deploy-*.dump ${L.backups}/pre-restore-*.dump`), log);
});

test("дъмп с PGDMP, но под 1024 B след декриптиране → return 1, без файл", { skip: !GPG && "няма gpg" }, () => {
  const L = layout({ dump: TINY });
  const { log, rc } = run(L);
  assert.equal(rc, 1, log);
  assert.deepEqual(files(L), []);
  assert.match(log, /WARN .*само \d+B/);
});

test("провал при нова снимка → старите криптирани НЕ се пипат (ротация само след успех)", { skip: !GPG && "няма gpg" }, () => {
  const L = layout({ dump: BROKEN });
  aged(L, "pre-deploy-20260901-000000.dump.gpg", 90);
  const { rc } = run(L);
  assert.equal(rc, 1);
  assert.deepEqual(files(L), ["pre-deploy-20260901-000000.dump.gpg"]);
});

// Задържането при деплой не стига: сервиз без деплой 3 месеца пак би пазил снимка 3 месеца. Дневният
// таймер (backup-postgres.sh) чисти след успешен дневен бекъп. `id` е заглушен (скриптът иска root).
test("дневният бекъп също трие pre-deploy-*.dump.gpg и явни pre-deploy-*.dump по-стари от 30 дни", { skip: !GPG && "няма gpg" }, () => {
  const L = layout();
  writeFileSync(join(L.bin, "id"), "#!/bin/sh\necho 0\n", { mode: 0o755 });
  const old = aged(L, "pre-deploy-20260901-000000.dump.gpg", 31);
  const fresh = aged(L, "pre-deploy-20261210-000000.dump.gpg", 6);
  const plain = aged(L, "pre-deploy-20260801-000000.dump", 120);
  const plainFresh = aged(L, "pre-deploy-20261205-000000.dump", 11);
  const r = spawnSync("bash", [join(root, "SupremeDiscordBot", "deploy", "backup-postgres.sh")], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${L.bin}:${process.env.PATH}`, GNUPGHOME: L.gnupg, BACKUP_DIR: L.backups,
      PASSPHRASE_FILE: L.pass, COMPOSE_DIR: join(L.base, "няма"), POSTGRES_USER: "bot", POSTGRES_DB: "discordbot" },
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(old), "31-дневната снимка е изтрита");
  assert.ok(existsSync(fresh), "6-дневната остава");
  assert.ok(!existsSync(plain), "явната на 120 дни е изтрита — 30 дни важат и за нея");
  assert.ok(existsSync(plainFresh), "явната на 11 дни остава (за нея е ръчната команда)");
  assert.ok(files(L).some((f) => /^supreme-\d{8}-\d{4}\.dump\.gpg$/.test(f)), "дневният бекъп е направен");
});
