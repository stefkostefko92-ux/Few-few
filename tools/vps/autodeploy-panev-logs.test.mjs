// autodeploy-panev-logs.test.mjs — 15-те дни на nginx дневниците на panev стигат до сървъра (12.2026).
//
// informativa на panevascensori.it обещава: дневниците на уеб сървъра се трият автоматично след 15
// дни. Изпълнителят на обещанието е panev/deploy/logrotate.conf, а на сървъра го слага
// `panev_nginx_logs` в deploy/autodeploy.sh при всеки деплой на panev. Какво пише в конфига и защо
// (подпапка, ifempty, ден резерв) пази panev/test/log-retention.test.js; тук се пази доставката:
//  - подпапката /var/log/nginx/panev е на www-data:adm; симлинк на нейно място → отказ (CWE-59);
//  - празните access.log и error.log се създават, ако липсват: така ротацията и firstaction-ът,
//    който чисти старите плоски файлове, тръгват всеки ден още преди vhost-ът да пише в подпапката;
//    съществуващ дневник не се пипа;
//  - конфигът отива в /etc/logrotate.d/panev; „duplicate log entry“ и vhost със старите пътища
//    дават предупреждение;
//  - нищо от това не проваля деплоя: под `set -euo pipefail` пробегът продължава.
// Последният тест пуска истинския logrotate (ако го има и сме root) върху копие на конфига в пясъчник.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, existsSync,
  symlinkSync, readdirSync, utimesSync, statSync, lstatSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf8");
const repoConf = readFileSync(join(root, "panev", "deploy", "logrotate.conf"), "utf8");
const fn = (name) => {
  const m = script.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}`, "m"));
  assert.ok(m, `функцията ${name} съществува`);
  return m[0];
};
const cfgLine = (name) => {
  const m = script.match(new RegExp(`^${name}="\\$\\{${name}:-[^\\n]*$`, "m"));
  assert.ok(m, `${name} има стойност по подразбиране в блока „КОНФИГУРАЦИЯ“`);
  return m[0];
};

const NEW_VHOST = "access_log /var/log/nginx/panev/access.log;\nerror_log  /var/log/nginx/panev/error.log;\n";
const OLD_VHOST = "access_log /var/log/nginx/panev.access.log;\nerror_log  /var/log/nginx/panev.error.log;\n";

// `vhost` — съдържанието на активния vhost (null: няма vhost); `conf` — false: release без
// deploy/logrotate.conf; `lr` — "dup" | "clean" | "absent"; `installFail` — install връща 1;
// `prep(dir)` — подготовка на файловата система преди пробега.
function run({ vhost = NEW_VHOST, conf = true, lr = "clean", installFail = false, prep } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "panev-logs-")));
  try {
    const src = join(base, "release");
    const logs = join(base, "var", "log", "nginx", "panev");
    const rot = join(base, "etc", "logrotate.d", "panev");
    const vh = join(base, "etc", "nginx", "sites-enabled", "panev.conf");
    const log = join(base, "log.txt");
    writeFileSync(log, "");
    mkdirSync(join(src, "panev", "deploy"), { recursive: true });
    mkdirSync(dirname(logs), { recursive: true });
    mkdirSync(dirname(rot), { recursive: true });
    mkdirSync(dirname(vh), { recursive: true });
    if (conf) writeFileSync(join(src, "panev", "deploy", "logrotate.conf"), repoConf);
    if (vhost !== null) writeFileSync(vh, vhost.replaceAll("/var/log/nginx/panev", logs));
    prep?.({ base, logs });
    const cfg = [
      "set -euo pipefail",
      `SRC="${src}"`, `L="${log}"`, `INSTALL_FAIL="${installFail ? 1 : 0}"`,
      cfgLine("PANEV_NGINX_LOGS"), cfgLine("PANEV_LOGROTATE"), cfgLine("PANEV_VHOST"),
      `PANEV_NGINX_LOGS="${logs}"`, `PANEV_LOGROTATE="${rot}"`, `PANEV_VHOST="${vh}"`,
      'warn(){ echo "WARN $*" >> "$L"; }; log(){ :; }; ok(){ :; }',
      // install без -o/-g (тестът не е задължително root) — останалото е истинският install.
      'install(){ echo "install $*" >> "$L"; [ "$INSTALL_FAIL" = 1 ] && return 1; local a=(); while [ $# -gt 0 ]; do',
      '  case "$1" in -o|-g) shift 2;; *) a+=("$1"); shift;; esac; done; command install "${a[@]}"; }',
      lr === "absent" ? "PATH=/usr/bin:/bin" : "",
      lr === "dup"
        ? `logrotate(){ echo "reading config file /etc/logrotate.conf"; echo "error: nginx:1 duplicate log entry for ${logs}/access.log"; return 1; }`
        : lr === "clean" ? 'logrotate(){ echo "reading config file /etc/logrotate.conf"; return 0; }' : "",
      fn("panev_nginx_logs"),
      "panev_nginx_logs",
      'echo "NEXT_PRODUCT_RAN" >> "$L"',
    ].join("\n");
    let code = 0;
    try { execFileSync("bash", ["-c", cfg], { encoding: "utf8", stdio: "pipe" }); } catch (e) { code = e.status; }
    const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
    return {
      code, log: readFileSync(log, "utf8"), logs, isLink: existsSync(logs) && lstatSync(logs).isSymbolicLink(),
      access: read(join(logs, "access.log")), error: read(join(logs, "error.log")), rot: read(rot),
      files: existsSync(logs) ? readdirSync(logs).sort() : [],
    };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

test("чист сървър: подпапка, празни дневници, конфигът в /etc/logrotate.d/panev — без предупреждения", () => {
  const r = run();
  assert.equal(r.code, 0);
  assert.match(r.log, /NEXT_PRODUCT_RAN/);
  assert.doesNotMatch(r.log, /WARN/);
  // root:adm 0755 като /var/log/nginx: папка на www-data е шаблонът на CVE-2016-1247 (chown по симлинк при USR1).
  assert.match(r.log, new RegExp(`^install -d -o root -g adm -m 0755 ${r.logs}$`, "m"));
  assert.doesNotMatch(r.log, /^install -d -o www-data/m);
  assert.match(r.log, new RegExp(`^install -o www-data -g adm -m 0640 /dev/null ${r.logs}/error\\.log$`, "m"));
  assert.deepEqual(r.files, ["access.log", "error.log"]);
  assert.equal(r.access, "");
  assert.equal(r.error, "");
  assert.equal(r.rot, repoConf, "конфигът е байт по байт този от release-а");
});

test("съществуващ дневник не се пипа", () => {
  const r = run({ prep: ({ logs }) => { mkdirSync(logs); writeFileSync(join(logs, "access.log"), "1.2.3.4 GET /\n"); } });
  assert.equal(r.access, "1.2.3.4 GET /\n");
  assert.equal(r.error, "");
});

test("симлинк на мястото на подпапката: отказ, нищо не се пише през него, пробегът продължава", () => {
  let target;
  const r = run({ prep: ({ base, logs }) => { target = join(base, "elsewhere"); mkdirSync(target); symlinkSync(target, logs); } });
  assert.equal(r.code, 0);
  assert.ok(r.isLink, "симлинкът е непокътнат");
  assert.match(r.log, /WARN panev: .*СИМЛИНК/);
  assert.equal(r.rot, null, "без конфиг, щом подпапката не е наша");
  assert.match(r.log, /NEXT_PRODUCT_RAN/);
});

test("симлинк на мястото на дневник: предупреждение, връзката и целта остават", () => {
  let target;
  const r = run({ prep: ({ base, logs }) => {
    mkdirSync(logs); target = join(base, "secret"); writeFileSync(target, "secret\n"); symlinkSync(target, join(logs, "error.log"));
  } });
  assert.equal(r.code, 0);
  assert.match(r.log, /WARN panev: .*error\.log е СИМЛИНК/);
  assert.equal(r.error, "secret\n", "целта не е презаписана");
  assert.equal(r.access, "");
  assert.match(r.log, /NEXT_PRODUCT_RAN/);
});

test("vhost със старите плоски пътища: предупреждение с препратка към DEPLOY.md", () => {
  const r = run({ vhost: OLD_VHOST });
  assert.equal(r.code, 0);
  assert.match(r.log, /WARN panev: vhost-ът .* още пише дневниците извън .*panev\/DEPLOY\.md/);
  assert.equal(r.rot, repoConf, "конфигът пак е сложен — той чисти и старите плоски файлове");
  assert.match(r.log, /NEXT_PRODUCT_RAN/);
});

test("без vhost: без второ предупреждение (за липсващия vhost предупреждава deploy_panev)", () => {
  const r = run({ vhost: null });
  assert.doesNotMatch(r.log, /WARN/);
});

test("logrotate отчита „duplicate log entry“: предупреждение, деплоят не пада", () => {
  const r = run({ lr: "dup" });
  assert.equal(r.code, 0);
  assert.match(r.log, /WARN panev: logrotate: два конфига се бият за един дневник/);
  assert.match(r.log, /NEXT_PRODUCT_RAN/);
});

test("без logrotate на машината: без проверка за дубли, без провал", () => {
  const r = run({ lr: "absent" });
  assert.equal(r.code, 0);
  assert.doesNotMatch(r.log, /duplicate|два конфига/);
  assert.match(r.log, /NEXT_PRODUCT_RAN/);
});

test("install пада: предупреждение „НЕ са гарантирани“, пробегът продължава под set -e", () => {
  const r = run({ installFail: true });
  assert.equal(r.code, 0);
  assert.match(r.log, /WARN panev: .*15-те дни .*НЕ са гарантирани/);
  assert.match(r.log, /NEXT_PRODUCT_RAN/);
});

test("release без deploy/logrotate.conf: предупреждение, пробегът продължава", () => {
  const r = run({ conf: false });
  assert.equal(r.code, 0);
  assert.equal(r.rot, null);
  assert.match(r.log, /WARN panev: няма deploy\/logrotate\.conf/);
  assert.match(r.log, /NEXT_PRODUCT_RAN/);
});

test("deploy_panev подготвя дневниците преди кода — и при провален `npm ci` или сонда", () => {
  const body = fn("deploy_panev");
  const call = body.search(/^ {2}panev_nginx_logs\b/m);
  assert.ok(call > 0, "deploy_panev вика panev_nginx_logs");
  assert.ok(call < body.indexOf("rsync -a --delete"), "преди rsync-а и npm ci");
});

// Истинският logrotate върху копие на конфига: пътищата сочат пясъчника, pid файл няма (postrotate не
// бива да пада), състоянието е отпреди два дни (ротацията е дължима).
const lrBin = spawnSync("bash", ["-c", "command -v logrotate"], { encoding: "utf8", env: { ...process.env, PATH: `${process.env.PATH}:/usr/sbin:/sbin` } }).stdout.trim();
const isRoot = typeof process.getuid === "function" && process.getuid() === 0;
const hasWww = spawnSync("getent", ["passwd", "www-data"]).status === 0 && spawnSync("getent", ["group", "adm"]).status === 0;
test("истински logrotate: тих error.log се върти, старото се трие, плоските остатъци — също", { skip: !(lrBin && isRoot && hasWww) && "няма logrotate, root или www-data/adm" }, () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "panev-lr-")));
  try {
    const ngx = join(base, "nginx");
    const sub = join(ngx, "panev");
    mkdirSync(sub, { recursive: true, mode: 0o755 });
    const conf = join(base, "panev.conf");
    writeFileSync(conf, repoConf.replaceAll("/var/run/nginx.pid", join(base, "nginx.pid")).replaceAll("/var/log/nginx", ngx), { mode: 0o644 });
    const day = 86400;
    const now = Date.now() / 1000;
    const put = (p, body, ageDays) => { writeFileSync(p, body); utimesSync(p, now - ageDays * day, now - ageDays * day); };
    put(join(sub, "access.log"), "1.2.3.4 GET /\n", 0);
    put(join(sub, "error.log"), "", 0); // тих — notifempty би го прескочил завинаги
    put(join(sub, "error.log.2.gz"), "x", 3);
    put(join(sub, "error.log.5.gz"), "x", 20); // над maxage
    put(join(sub, "error.log.13.gz"), "x", 13); // над rotate след завъртането
    // Плоските пътища от преди преместването.
    put(join(ngx, "panev.access.log"), "still written\n", 0);
    put(join(ngx, "panev.access.log.2.gz"), "x", 10);
    put(join(ngx, "panev.access.log.7.gz"), "x", 20);
    put(join(ngx, "panev.error.log"), "old\n", 20); // тихият стар error.log
    put(join(ngx, "other.access.log.9.gz"), "x", 30); // чужд сайт — не е наш
    const d = new Date((now - 2 * day) * 1000);
    const stamp = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}-0:0:0`;
    writeFileSync(join(base, "nginx.pid"), "999999\n"); // остарял pid: postrotate не бива да проваля пробега
    const state = join(base, "state");
    writeFileSync(state, `logrotate state -- version 2\n"${join(sub, "access.log")}" ${stamp}\n"${join(sub, "error.log")}" ${stamp}\n`);
    const r = spawnSync(lrBin, ["-s", state, conf], { encoding: "utf8" });
    assert.equal(r.status, 0, `logrotate излиза с 0 (и с остарял pid на nginx): ${r.stderr}`);
    const left = readdirSync(sub).sort();
    assert.ok(left.includes("error.log.1"), `тихият error.log е завъртян (ifempty): ${left}`);
    assert.ok(!left.some((f) => /^error\.log\.1[34]/.test(f)), `нищо над rotate: ${left}`);
    for (const f of left) {
      const age = (now - statSync(join(sub, f)).mtimeMs / 1000) / day;
      assert.ok(age < 15, `${f} е на ${age.toFixed(1)} дни`);
    }
    const flat = readdirSync(ngx).filter((f) => f !== "panev").sort();
    assert.deepEqual(flat, ["other.access.log.9.gz", "panev.access.log", "panev.access.log.2.gz"],
      "плоските файлове на panev над срока са изтрити; пресните и чуждите остават");
    // Пакетният глоб (/var/log/nginx/*.log) и нашият конфиг заедно: дублиране няма.
    const pkg = join(base, "nginx-pkg.conf");
    writeFileSync(pkg, `${ngx}/*.log {\n  daily\n  rotate 14\n  missingok\n  notifempty\n}\n`, { mode: 0o644 });
    const all = join(base, "all.conf");
    writeFileSync(all, `include ${pkg}\ninclude ${conf}\n`, { mode: 0o644 });
    const dbg = spawnSync(lrBin, ["-d", "-s", join(base, "state-d"), all], { encoding: "utf8" });
    assert.doesNotMatch(`${dbg.stdout}${dbg.stderr}`, /duplicate log entry/i);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
