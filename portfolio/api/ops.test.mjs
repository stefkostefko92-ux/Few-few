// api/ops.test.mjs — алармата (кога праща писмо) и седмичният отчет (какво брои и какво НЕ издава).
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { decide, message, probe, REMIND_MS } from "./watch.mjs";
import { aggregate, logTime, parseLine, render, sourceOf } from "./report.mjs";
import { mailOwner } from "./mail.mjs";

const F = [{ path: "/api/health", what: "формата", reason: "HTTP 502" }];

test("аларма: един провал мълчи, вторият праща, после мълчи до напомнянето, оправянето праща", () => {
  let r = decide({}, F, 1000); assert.equal(r.mail, null);
  r = decide(r.state, F, 2000); assert.equal(r.mail, "down"); assert.equal(r.since, 1000);
  r = decide(r.state, F, 3000); assert.equal(r.mail, null);
  r = decide(r.state, F, 2000 + REMIND_MS); assert.equal(r.mail, "remind");
  r = decide(r.state, [], 2001 + REMIND_MS); assert.equal(r.mail, "up"); assert.equal(r.since, 1000);
  r = decide(r.state, [], 2002 + REMIND_MS); assert.equal(r.mail, null);
});

test("аларма: единично премигване не праща нищо", () => {
  const a = decide({}, F, 1000), b = decide(a.state, [], 2000);
  assert.equal(a.mail, null); assert.equal(b.mail, null); assert.equal(b.state.fails, 0);
});

test("аларма: probe различава 200, 502 и отказана връзка", async () => {
  assert.equal(await probe("http://x", "/", async () => ({ status: 200 })), null);
  assert.equal(await probe("http://x", "/", async () => ({ status: 502 })), "HTTP 502");
  assert.equal(await probe("http://x", "/", async () => { throw Object.assign(new Error("x"), { cause: { code: "ECONNREFUSED" } }); }), "ECONNREFUSED");
  assert.match(message("down", F, 0).text, /HTTP 502[\s\S]*journalctl -u portfolio-api/);
});

const UA = "Mozilla/5.0 (Windows NT 10.0) Chrome/130";
const at = "26/Dec/2026:10:00:00 +0200", T = Date.UTC(2026, 11, 26, 8);
const row = (ip, url, { status = 200, ref = "-", ua = UA, method = "GET" } = {}) => `${ip} - - [${at}] "${method} ${url} HTTP/2.0" ${status} 100 "${ref}" "${ua}"`;

test("отчет: часовата зона и редът се четат вярно", () => {
  assert.equal(logTime(at), T);
  assert.equal(parseLine("боклук"), null);
  assert.equal(parseLine(row("192.0.2.4", "/bg/")).url, "/bg/");
});

test("отчет: брои хора и страници, не ботове, файлове и вътрешни кликове; IP не излиза", () => {
  const lines = [
    row("203.0.113.7", "/bg/", { ref: "https://www.google.com/" }),
    row("203.0.113.7", "/bg/demo/restorant/", { ref: "https://portfolio.carbonstealth.eu/bg/" }),
    row("198.51.100.9", "/it/?utm_source=biglietto"),
    row("198.51.100.9", "/bg/nyama/", { status: 404 }),
    row("192.0.2.1", "/bg/", { ua: "Googlebot/2.1" }),
    row("192.0.2.2", "/wp-login.php", { status: 404 }),
    row("203.0.113.7", "/api/contact", { method: "POST" }),
    row("203.0.113.7", "/api/contact", { method: "POST", status: 502 }),
  ];
  const a = aggregate(lines, T - 1000, T + 1000);
  assert.deepEqual([a.views, a.visits, a.enquiries, a.failedEnquiries], [3, 2, 1, 1]);
  assert.deepEqual([...a.demos.keys()], ["/bg/demo/restorant/"]);
  assert.deepEqual([...a.sources.keys()].sort(), ["google.com", "utm: biglietto"]);
  assert.deepEqual([...a.missing.keys()], ["/bg/nyama/"]);
  const text = render(a, aggregate([], 0, 1), T - 7 * 864e5, T);
  assert.match(text, /Неуспешни запитвания: 1/);
  assert.doesNotMatch(text, /203\.0\.113|198\.51\.100|Mozilla/);
  assert.equal(aggregate(lines, 0, 1000).views, 0);
});

test("отчет: източник — препращащ сайт, директно, счупен адрес", () => {
  assert.equal(sourceOf("/bg/", "https://l.facebook.com/x"), "l.facebook.com");
  assert.match(sourceOf("/bg/", "-"), /директно/);
  assert.equal(sourceOf("/bg/?utm_source=%E0%A4%A", "-"), "utm: ?");
});

test("имейл до нас: адресите идват от env, темата е с префикс", async () => {
  let sent;
  await mailOwner("Проба", "текст", { env: { CONTACT_TO: "a@example.com", CONTACT_FROM: "b@example.com" }, send: async (m) => { sent = m; } });
  assert.equal(sent.to[0].email, "a@example.com");
  assert.equal(sent.sender.email, "b@example.com");
  assert.equal(sent.subject, "[portfolio] Проба");
});

// Стъпка 7 на deploy.sh, истински изпълнена: подставени systemctl и curl, /etc във временна папка, без файл с ключ.
function step7(oldUnit) {
  const T = mkdtempSync(tmpdir() + "/pf-dep-");
  for (const d of ["etc/systemd/system", "bin"]) mkdirSync(`${T}/${d}`, { recursive: true });
  const unit = `${T}/etc/systemd/system/portfolio-api.service`;
  if (oldUnit) writeFileSync(unit, "Restart=always\n");
  writeFileSync(`${T}/bin/systemctl`, `#!/bin/bash\necho "$*" >> ${T}/log\n`);
  writeFileSync(`${T}/bin/curl`, "#!/bin/bash\necho 000\n");
  for (const f of ["systemctl", "curl"]) chmodSync(`${T}/bin/${f}`, 0o755);
  const src = readFileSync(new URL("../deploy.sh", import.meta.url), "utf8");
  const part = src.slice(src.indexOf("# 7. Контактният"), src.indexOf("# IndexNow (Bing")) + src.slice(src.indexOf("# Последното на екрана"));
  const here = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
  const r = spawnSync("bash", ["-c", `set -euo pipefail\nDOMAIN=x\nHERE="${here}"\n${part.replaceAll("/etc/", `${T}/etc/`)}`], { encoding: "utf8", env: { ...process.env, PATH: `${T}/bin:${process.env.PATH}` } });
  const read = (f) => (existsSync(f) ? readFileSync(f, "utf8") : "");
  const out = { code: r.status, text: r.stdout + r.stderr, unit: read(unit), log: read(`${T}/log`) };
  rmSync(T, { recursive: true, force: true });
  return out;
}

test("деплой без ключ: старата услуга получава новия юнит и спира видимо, вместо да се върти", () => {
  const r = step7(true);
  assert.equal(r.code, 3, r.text);
  assert.match(r.unit, /StartLimitBurst=10/);
  assert.match(r.log, /daemon-reload[\s\S]*restart portfolio-api/);
  assert.match(r.text, /ФОРМАТА ЗА ЗАПИТВАНЕ НЕ РАБОТИ/);
  const fresh = step7(false);
  assert.equal(fresh.code, 3);
  assert.equal(fresh.unit + fresh.log, "", "без услуга не се създава нова");
});
