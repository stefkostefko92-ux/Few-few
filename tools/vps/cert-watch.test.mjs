// cert-watch.test.mjs — истинският deploy/cert-watch/cert-watch.sh срещу стъбове (30.11.2026).
//
// Прегледът на #550 (Кодаджията + VPS-аджията, Medium):
//   1) при провален reload скриптът пак докосваше pid файла на nginx → на следващия ден „стар
//      сертификат в паметта“ вече не се виждаше и тревогата изчезваше, докато nginx сервира стария
//      сертификат до изтичането му (инцидентът от 10.10, този път без сигнал);
//   2) изоставен сертификат (домейн, който nginx вече не ползва) падаше при подновяване всеки ден и
//      държеше услугата постоянно failed — истинска нова тревога не променяше нищо.
//
// certbot, nginx и systemctl са стъбове в PATH; сертификатите са истински (openssl, кратък срок).
// Без bash или openssl тестът се пропуска.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync, utimesSync, existsSync, chmodSync, rmSync } from "node:fs";
import { spawnSync, execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = join(root, "deploy", "cert-watch", "cert-watch.sh");
const has = (cmd) => { try { execFileSync("sh", ["-c", `command -v ${cmd}`], { stdio: "ignore" }); return true; } catch { return false; } };
const skip = !(has("bash") && has("openssl")) && "нужни са bash и openssl";

/** Пясъчник: LIVE_DIR с по един сертификат на име, nginx конфигурация, стъбове и лог на извикванията. */
function sandbox({ certs, nginxRefs = [], nginxTestFails = false, availableRefs = [], nginxDump = "", days = true, now = null }) {
  const dir = mkdtempSync(join(tmpdir(), "cert-watch-"));
  const live = join(dir, "live");
  const conf = join(dir, "nginx");
  const bin = join(dir, "bin");
  const calls = join(dir, "calls.log");
  for (const d of [live, join(conf, "sites-enabled"), bin]) mkdirSync(d, { recursive: true });
  for (const [name, days] of Object.entries(certs)) {
    mkdirSync(join(live, name));
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-subj", `/CN=${name}`, "-days", String(days),
      "-keyout", join(live, name, "privkey.pem"), "-out", join(live, name, "fullchain.pem")], { stdio: "ignore" });
  }
  writeFileSync(join(conf, "sites-enabled", "site.conf"),
    nginxRefs.map((n) => `ssl_certificate ${live}/${n}/fullchain.pem;\n`).join(""));
  mkdirSync(join(conf, "sites-available"), { recursive: true });
  // само в sites-available и в бекъп извън sites-enabled — nginx НЕ ги зарежда
  writeFileSync(join(conf, "sites-available", "old.conf"), availableRefs.map((n) => `ssl_certificate ${live}/${n}/fullchain.pem;\n`).join(""));
  writeFileSync(join(conf, "old.conf.bak.1"), availableRefs.map((n) => `ssl_certificate ${live}/${n}/fullchain.pem;\n`).join(""));
  const stub = (name, body) => { writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${calls}"\n${body}\n`); chmodSync(join(bin, name), 0o755); };
  stub("certbot", 'case "$1" in renew) exit 1;; *) exit 0;; esac');
  const dump = nginxDump.replaceAll("$LIVE", live);
  stub("nginx", nginxTestFails ? "exit 1" : dump ? `[ "$1" = "-T" ] && printf '%s\\n' '${dump}'; exit 0` : "exit 0");
  stub("systemctl", "exit 0");
  const pid = join(dir, "nginx.pid");
  writeFileSync(pid, "1\n");
  const old = new Date(Date.now() - 3 * 86400_000);
  utimesSync(pid, old, old); // nginx е зареждал преди сертификатите → „стар в паметта“
  const run = () => spawnSync("bash", [script], {
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH}`, LIVE_DIR: live, NGINX_PID: pid, NGINX_CONF_DIR: conf,
      ...(days ? { ALARM_DAYS: "7", RENEW_DAYS: "30" } : {}),
      ...(now ? { CERT_WATCH_NOW: String(now) } : {}),
    },
  });
  const log = () => (existsSync(calls) ? readFileSync(calls, "utf8") : "");
  return { dir, pid, run, log, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test("провален reload НЕ докосва pid файла — тревогата остава и на следващия ден", { skip }, () => {
  const s = sandbox({ certs: { "site.example": 60 }, nginxRefs: ["site.example"], nginxTestFails: true });
  try {
    const before = statSync(s.pid).mtimeMs;
    const first = s.run();
    assert.equal(first.status, 1, `първото пускане вдига тревога\n${first.stdout}${first.stderr}`);
    assert.equal(statSync(s.pid).mtimeMs, before, "pid файлът е докоснат след провален reload");
    const second = s.run();
    assert.equal(second.status, 1, `и второто — nginx още държи стария сертификат\n${second.stdout}`);
  } finally { s.cleanup(); }
});

test("успешен reload докосва pid файла — следващото пускане е зелено", { skip }, () => {
  const s = sandbox({ certs: { "site.example": 60 }, nginxRefs: ["site.example"] });
  try {
    const before = statSync(s.pid).mtimeMs;
    assert.equal(s.run().status, 0);
    assert.ok(statSync(s.pid).mtimeMs > before, "pid файлът не е отбелязан като зареден");
    assert.match(s.log(), /systemctl reload nginx/);
    assert.equal(s.run().status, 0);
  } finally { s.cleanup(); }
});

test("изоставен сертификат (nginx не го ползва) не държи услугата failed и не се подновява", { skip }, () => {
  const s = sandbox({ certs: { "site.example": 60, "old.example": 3 }, nginxRefs: ["site.example"] });
  try {
    const r = s.run();
    assert.equal(r.status, 0, `изоставеният сертификат вдигна тревога\n${r.stdout}`);
    assert.match(r.stdout, /old\.example.*не се ползва от nginx/);
    assert.doesNotMatch(s.log(), /certbot renew --cert-name old\.example/);
  } finally { s.cleanup(); }
});

test("ползван сертификат под ALARM_DAYS, който не се подновява → тревога (изход 1)", { skip }, () => {
  const s = sandbox({ certs: { "site.example": 3 }, nginxRefs: ["site.example"] });
  try {
    const r = s.run();
    assert.equal(r.status, 1);
    assert.match(r.stdout, /ТРЕВОГА: site\.example/);
    assert.match(s.log(), /certbot renew --cert-name site\.example/);
  } finally { s.cleanup(); }
});

// VPS-аджията (#550, Low): install_cert_watch се вика като `install_cert_watch || warn …`, а под
// `||` bash изключва set -e в цялото тяло — провален `install` (пълен диск) не спира функцията и
// логът казва „активно“. Всяка стъпка трябва сама да връща грешката.
test("install_cert_watch: всяка стъпка на инсталацията връща грешката (set -e не важи под ||)", () => {
  const src = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf8");
  const m = src.match(/^install_cert_watch\(\) \{\n[\s\S]*?^\}/m);
  assert.ok(m, "функцията install_cert_watch съществува");
  assert.match(src, /^install_cert_watch \|\| warn/m, "викането е под ||");
  const steps = m[0].split("\n").filter((l) => /^\s*(install |systemctl daemon-reload)/.test(l));
  assert.ok(steps.length >= 5, `намерени ${steps.length} стъпки`);
  for (const l of steps) assert.match(l, /\|\| return 1\s*$/, `стъпката не връща грешката: ${l.trim()}`);
});

// ── Дребните бележки от прегледа на #550 (VPS-аджията, Low) ───────────────────

test("in_use: сертификат само в sites-available и в .bak извън заредената конфигурация не се брои за ползван", { skip }, () => {
  const s = sandbox({ certs: { "site.example": 60, "gone.example": 3 }, nginxRefs: ["site.example"], availableRefs: ["gone.example"] });
  try {
    const r = s.run();
    assert.equal(r.status, 0, `сертификат от бекъп копие държи услугата failed\n${r.stdout}`);
    assert.match(r.stdout, /gone\.example.*не се ползва от nginx/);
  } finally { s.cleanup(); }
});

test("in_use: заредената конфигурация (nginx -T) е истината", { skip }, () => {
  const s = sandbox({ certs: { "site.example": 3 }, nginxDump: "ssl_certificate $LIVE/site.example/fullchain.pem;" });
  try {
    const r = s.run();
    assert.doesNotMatch(r.stdout, /не се ползва/);
    assert.match(s.log(), /certbot renew --cert-name site\.example/, "ползваният сертификат не се подновява");
  } finally { s.cleanup(); }
});

test("праговете следват живота: току-що издаден 6-дневен сертификат не вдига тревога", { skip }, () => {
  const s = sandbox({ certs: { "short.example": 6 }, nginxRefs: ["short.example"], days: false });
  try {
    const r = s.run();
    assert.equal(r.status, 0, `постоянна тревога за краткотраен сертификат\n${r.stdout}`);
    assert.doesNotMatch(s.log(), /certbot renew --cert-name short\.example/);
  } finally { s.cleanup(); }
});

test("праговете следват живота: 90-дневен на 5 дни преди края → подновяване и тревога", { skip }, () => {
  const now = Math.floor(Date.now() / 1000) + 85 * 86400;
  const s = sandbox({ certs: { "site.example": 90 }, nginxRefs: ["site.example"], days: false, now });
  try {
    const r = s.run();
    assert.equal(r.status, 1);
    assert.match(r.stdout, /ТРЕВОГА: site\.example/);
    assert.match(s.log(), /certbot renew --cert-name site\.example/);
  } finally { s.cleanup(); }
});

test("cert-watch.service: таймаут и минимална изолация (увиснал certbot не блокира таймера)", () => {
  const unit = readFileSync(join(root, "deploy", "cert-watch", "cert-watch.service"), "utf8");
  assert.match(unit, /^TimeoutStartSec=\d+min$/m);
  assert.match(unit, /^PrivateTmp=yes$/m);
  assert.match(unit, /^ProtectHome=yes$/m);
  assert.doesNotMatch(unit, /^ProtectSystem=/m, "nginx плъгинът на certbot пише в /etc/nginx");
});

test("install_cert_watch: провален enable на таймера не завършва с „активно“", () => {
  const src = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf8");
  const m = src.match(/^install_cert_watch\(\) \{\n[\s\S]*?^\}/m);
  const line = m[0].split("\n").find((l) => l.includes("enable --now cert-watch.timer"));
  assert.match(line, /return 1/, `enable на таймера не връща грешката: ${line.trim()}`);
});

// Прегледът на #555 (Кодаджията + VPS-аджията, средна): `nginx -T | grep -q` под pipefail — grep
// излиза при първото съвпадение, nginx получава SIGPIPE и тръбата е „неуспешна“ → ползван
// сертификат изглеждаше неползван: без подновяване и без тревога.
test("in_use: голям изход на nginx -T (над буфера на тръбата) не скрива ползвания сертификат", { skip }, () => {
  const filler = "# " + "x".repeat(120);
  const dump = ["ssl_certificate $LIVE/site.example/fullchain.pem;", ...Array(3000).fill(filler)].join("\n");
  const s = sandbox({ certs: { "site.example": 3 }, nginxDump: dump });
  try {
    const r = s.run();
    assert.doesNotMatch(r.stdout, /не се ползва/, r.stdout);
    assert.match(s.log(), /certbot renew --cert-name site\.example/);
    assert.equal(r.status, 1, "тревогата за изтичащия сертификат липсва");
  } finally { s.cleanup(); }
});

test("in_use без nginx -T: сертификат през include (snippets/) се брои за ползван", { skip }, () => {
  const s = sandbox({ certs: { "site.example": 3 } });
  try {
    const conf = join(s.dir, "nginx");
    mkdirSync(join(conf, "snippets"), { recursive: true });
    writeFileSync(join(conf, "snippets", "ssl-site.conf"), `ssl_certificate ${join(s.dir, "live")}/site.example/fullchain.pem;\n`);
    writeFileSync(join(conf, "sites-enabled", "site.conf"), "include snippets/ssl-site.conf;\n");
    const r = s.run();
    assert.doesNotMatch(r.stdout, /не се ползва/, r.stdout);
  } finally { s.cleanup(); }
});
