// supreme-restore-predump.test.mjs — снимката на живата база преди restore е КРИПТИРАНА и има
// задържане (DPA §5.1: „30-day retention, encrypted at rest“), 2026-12-16.
//
// Преди: restore-postgres.sh пишеше явен `pre-restore-<TS>.dump` без срок — копие на всички данни на
// диска, некриптирано и без ротация. Тестът е ИЗПЪЛНИМ: пуска истинския скрипт с bash; docker и id са
// заглушени, gpg е истинският (временен GNUPGHOME), за да докажем, че снимката се отваря със същата
// парола и се връща със същия скрипт.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, statSync, readdirSync, readFileSync, utimesSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RESTORE = join(root, "SupremeDiscordBot", "deploy", "restore-postgres.sh");
const BACKUP = join(root, "SupremeDiscordBot", "deploy", "backup-postgres.sh");
const GPG = spawnSync("bash", ["-c", "command -v gpg"], { encoding: "utf8" }).stdout.trim();
const DAY = 24 * 3600 * 1000;
const bases = [];
after(() => {
  for (const b of bases) {
    spawnSync("gpgconf", ["--homedir", join(b, "gnupg"), "--kill", "all"]);
    rmSync(b, { recursive: true, force: true });
  }
});

// Текущата (жива) база и бекъпът, от който връщаме — различни, за да личи кое е в снимката.
const LIVE = "PGDMP" + "ЖИВА-БАЗА-ЗА-ТЕСТ " + randomBytes(3000).toString("hex");
const SOURCE = "PGDMP" + "БЕКЪП-ЗА-ВРЪЩАНЕ " + randomBytes(3000).toString("hex");
const TINY = "PGDMP" + randomBytes(50).toString("hex"); // под 1024 B

function layout({ dumpRc = 0, live = LIVE, restoreRc = 0 } = {}) {
  const base = mkdtempSync(join(tmpdir(), "supreme-restore-"));
  bases.push(base);
  const L = { base, backups: join(base, "backups"), bin: join(base, "bin"), gnupg: join(base, "gnupg"),
    pass: join(base, "pass"), live: join(base, "live"), log: join(base, "log.txt"), src: join(base, "src.dump.gpg") };
  for (const p of [L.bin, L.gnupg, L.backups]) mkdirSync(p, { recursive: true, mode: 0o700 });
  writeFileSync(L.pass, "тестова-парола-" + "y".repeat(20), { mode: 0o600 });
  writeFileSync(L.live, live);
  writeFileSync(join(L.bin, "id"), "#!/bin/sh\necho 0\n", { mode: 0o755 });
  // docker: ps → контейнерът; exec … pg_dump → живата база (код dumpRc); pg_restore изяжда входа;
  // psql: брой таблици → 7; stop/start → нищо. Всяко извикване отива в дневника.
  writeFileSync(join(L.bin, "docker"), [
    "#!/bin/sh",
    `echo "docker $*" >> "${L.log}"`,
    'case "$1" in',
    "  ps) echo supremebot_postgres ;;",
    '  exec) case " $* " in',
    `      *" pg_dump "*) cat "${L.live}"; exit ${dumpRc} ;;`,
    `      *" pg_restore "*) cat >/dev/null; exit ${restoreRc} ;;`,
    '      *" psql "*) echo 7 ;;',
    "      *) : ;;",
    "    esac ;;",
    "esac",
    "",
  ].join("\n"), { mode: 0o755 });
  execFileSync(GPG, ["--batch", "--yes", "--quiet", "--pinentry-mode", "loopback", "--no-symkey-cache",
    "--passphrase-file", L.pass, "--symmetric", "--cipher-algo", "AES256", "-o", L.src],
  { input: SOURCE, env: { ...process.env, GNUPGHOME: L.gnupg } });
  return L;
}

function env(L) {
  return { ...process.env, PATH: `${L.bin}:${process.env.PATH}`, GNUPGHOME: L.gnupg, BACKUP_DIR: L.backups,
    PASSPHRASE_FILE: L.pass, COMPOSE_DIR: join(L.base, "няма"), POSTGRES_USER: "bot", POSTGRES_DB: "discordbot" };
}
const files = (L) => readdirSync(L.backups).sort();
const decrypt = (L, file) => execFileSync(GPG, ["--batch", "--quiet", "--pinentry-mode", "loopback", "--no-symkey-cache",
  "--passphrase-file", L.pass, "--decrypt", file], { env: { ...process.env, GNUPGHOME: L.gnupg } });

test("снимката преди restore е `pre-restore-<TS>.dump.gpg` (600), с живата база вътре; явен файл няма", { skip: !GPG && "няма gpg" }, () => {
  const L = layout();
  const r = spawnSync("bash", [RESTORE, L.src, "--yes-i-know"], { encoding: "utf8", env: env(L) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const left = files(L);
  assert.equal(left.length, 1, left.join(" "));
  assert.match(left[0], /^pre-restore-\d{8}-\d{6}\.dump\.gpg$/, "само криптираният файл, без .dump и без .partial");
  const pre = join(L.backups, left[0]);
  assert.equal(statSync(pre).mode & 0o777, 0o600);
  const raw = readFileSync(pre);
  assert.ok(!raw.includes(Buffer.from("PGDMP")) && !raw.includes(Buffer.from("ЖИВА")), "на диска няма явно съдържание");
  assert.equal(decrypt(L, pre).toString("utf8"), LIVE, "вътре е живата база отпреди restore");
  assert.match(r.stdout, /pre-restore-\d{8}-\d{6}\.dump\.gpg/, "казва къде е снимката");
});

test("снимката преди restore се връща със същия скрипт (минава неговата проверка за PGDMP)", { skip: !GPG && "няма gpg" }, () => {
  const L = layout();
  assert.equal(spawnSync("bash", [RESTORE, L.src, "--yes-i-know"], { encoding: "utf8", env: env(L) }).status, 0);
  const pre = join(L.backups, files(L)[0]);
  const back = spawnSync("bash", [RESTORE, pre, "--list"], { encoding: "utf8", env: env(L) });
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.match(back.stdout, /валиден pg_dump custom формат/);
});

test("pg_dump на живата база пада → спира преди restore, без файл (нито явен, нито частичен)", { skip: !GPG && "няма gpg" }, () => {
  const L = layout({ dumpRc: 1 });
  const r = spawnSync("bash", [RESTORE, L.src, "--yes-i-know"], { encoding: "utf8", env: env(L) });
  assert.notEqual(r.status, 0, "без застраховка не възстановяваме живата база");
  assert.deepEqual(files(L), []);
  const log = existsSync(L.log) ? readFileSync(L.log, "utf8") : "";
  assert.doesNotMatch(log, /pg_restore --clean/, "restore не е пуснат");
});

test("живата база дава PGDMP под 1024 B → спира преди restore, без файл", { skip: !GPG && "няма gpg" }, () => {
  const L = layout({ live: TINY });
  const r = spawnSync("bash", [RESTORE, L.src, "--yes-i-know"], { encoding: "utf8", env: env(L) });
  assert.notEqual(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(files(L), []);
  assert.doesNotMatch(readFileSync(L.log, "utf8"), /pg_restore --clean/);
});

test("gpg пада при снимката → спира преди restore, без .partial", { skip: !GPG && "няма gpg" }, () => {
  const L = layout();
  // Обвивка около истинския gpg: криптирането (--symmetric) пише половин файл и пада; декриптирането минава.
  writeFileSync(join(L.bin, "gpg"), `#!/bin/sh\ncase " $* " in *" --symmetric "*) out=""; while [ $# -gt 0 ]; do [ "$1" = -o ] && out="$2"; shift; done; cat >/dev/null; echo half > "$out"; exit 2 ;; esac\nexec "${GPG}" "$@"\n`, { mode: 0o755 });
  const r = spawnSync("bash", [RESTORE, L.src, "--yes-i-know"], { encoding: "utf8", env: env(L) });
  assert.notEqual(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(files(L), [], "нито .partial, нито снимка");
  assert.doesNotMatch(readFileSync(L.log, "utf8"), /pg_restore --clean/);
});

test("--into: снимката не става (нова тестова база) → restore в тестовата база продължава, без файл", { skip: !GPG && "няма gpg" }, () => {
  const L = layout({ dumpRc: 1 });
  const r = spawnSync("bash", [RESTORE, L.src, "--yes-i-know", "--into", "supreme_restore_test"], { encoding: "utf8", env: env(L) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(files(L), []);
  assert.match(readFileSync(L.log, "utf8"), /pg_restore --clean[^\n]*-d supreme_restore_test/);
});

test("pg_restore с код ≠0 на живата база → подсказката дава точната снимка с --no-pre-dump", { skip: !GPG && "няма gpg" }, () => {
  const L = layout({ restoreRc: 1 });
  const r = spawnSync("bash", [RESTORE, L.src, "--yes-i-know"], { encoding: "utf8", env: env(L) });
  const out = r.stdout + r.stderr;
  const pre = files(L)[0];
  assert.match(pre, /^pre-restore-\d{8}-\d{6}\.dump\.gpg$/);
  assert.ok(out.includes(`${join(L.backups, pre)} --yes-i-know --no-pre-dump`), out);
});

test("pg_restore с код ≠0 в --into → НЕ предлага връщане в живата база (тя не е пипана)", { skip: !GPG && "няма gpg" }, () => {
  const L = layout({ restoreRc: 1 });
  const r = spawnSync("bash", [RESTORE, L.src, "--yes-i-know", "--into", "supreme_restore_test"], { encoding: "utf8", env: env(L) });
  const out = r.stdout + r.stderr;
  assert.doesNotMatch(out, /--no-pre-dump/, "никаква готова команда, която пише в живата база без снимка");
  assert.match(out, /живата база[^\n]*не е пипана/);
});

test("дневният бекъп трие старите снимки и когато самият дъмп пада", { skip: !GPG && "няма gpg" }, () => {
  const L = layout({ dumpRc: 1 });
  const mk = (name, days) => {
    const p = join(L.backups, name);
    writeFileSync(p, "стара снимка", { mode: 0o600 });
    const t = new Date(Date.now() - days * DAY);
    utimesSync(p, t, t);
    return p;
  };
  const oldEnc = mk("pre-restore-20260901-000000.dump.gpg", 31);
  const oldPlain = mk("pre-restore-20260801-000000.dump", 120);
  const daily = mk("supreme-20261115-0300.dump.gpg", 31);
  const r = spawnSync("bash", [BACKUP], { encoding: "utf8", env: env(L) });
  assert.notEqual(r.status, 0, "дъмпът пада → бекъпът се проваля");
  assert.ok(!existsSync(oldEnc) && !existsSync(oldPlain), "снимките над 30 дни са изтрити и без нов бекъп");
  assert.ok(existsSync(daily), "дневните бекъпи НЕ се ротират без успешен нов (fail-closed)");
});

test("дневният бекъп трие pre-restore-*.dump.gpg над 30 дни и недовършени .partial над ден; по-новите остават", { skip: !GPG && "няма gpg" }, () => {
  const L = layout();
  const mk = (name, days) => {
    const p = join(L.backups, name);
    writeFileSync(p, "стара снимка", { mode: 0o600 });
    const t = new Date(Date.now() - days * DAY);
    utimesSync(p, t, t);
    return p;
  };
  const old = mk("pre-restore-20260901-000000.dump.gpg", 31);
  const fresh = mk("pre-restore-20261210-000000.dump.gpg", 6);
  const stale = mk(".pre-deploy-20261201-000000.dump.gpg.partial", 2);
  const running = mk(".pre-restore-20261216-000000.dump.gpg.partial", 0);
  // Дневен бекъп на 30,5 дни: -mtime +30 закръгля надолу до 30 и го пазеше до ~32 дни.
  const daily = mk("supreme-20261115-0300.dump.gpg", 30.5);
  const dailySum = mk("supreme-20261115-0300.dump.gpg.sha256", 30.5);
  const r = spawnSync("bash", [BACKUP], { encoding: "utf8", env: env(L) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(old), "31-дневната снимка преди restore е изтрита");
  assert.ok(existsSync(fresh), "6-дневната остава");
  assert.ok(!existsSync(stale), "недовършен .partial от прекъснат деплой (2 дни) е изтрит");
  assert.ok(existsSync(running), "пресен .partial (може да е текуща снимка) не се пипа");
  assert.ok(!existsSync(daily) && !existsSync(dailySum), "дневен бекъп над 30 дни (30,5) е изтрит заедно с .sha256");
});
