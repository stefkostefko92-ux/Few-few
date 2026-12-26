// adblock-filters.test.mjs — ежедневните филтри на Supreme AdBlock: истинският deploy/adblock-filters/publish.sh и
// истинската adblock_live_filters от autodeploy.sh в пясъчник (systemctl е стъб, който изпълнява командите на услугата).
//
// Какво пази: публикува се само двойка файл + подпис, която разширението ще приеме; при всеки провал старата двойка
// остава; деплоят никога не връща по-стара версия (клиентите помнят последната видяна и отказват по-ниска).
// Без bash или openssl тестът се пропуска.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, verify } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const units = join(root, "deploy", "adblock-filters");
const has = (cmd) => { try { execFileSync("sh", ["-c", `command -v ${cmd}`], { stdio: "ignore" }); return true; } catch { return false; } };
const skip = !(has("bash") && has("openssl")) && "нужни са bash и openssl";
const base = JSON.parse(readFileSync(join(root, "adblock", "server", "filters.json"), "utf8"));
const V = Number(new Date().toISOString().slice(0, 10).replace(/-/g, "")) * 100; // таванът е утрешната дата
const NEW = V + 1, OLD = V;
const config = (version, domains = ["new-ad.com"], extra = {}) => JSON.stringify({ ...base, version, updated: "2026-12-21", blockDomains: domains, ...extra }, null, 1) + "\n";

/** Пясъчник: /opt/adblock-filters с истинските файлове и пробен ключ, www, ключ за подпис. */
function sandbox({ wrongKey = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "adblock-filters-"));
  const app = join(dir, "app"), www = join(dir, "www"), state = join(dir, "state");
  for (const d of [www, state, ...["tools", "lib", "scriptlets", "server"].map((x) => join(app, x))]) mkdirSync(d, { recursive: true });
  for (const f of ["tools/live_filters.mjs", "lib/abp2dnr.js", "scriptlets/policy.js", "server/filters.json"]) cpSync(join(root, "adblock", f), join(app, f));
  const pair = generateKeyPairSync("ed25519"), other = generateKeyPairSync("ed25519");
  const raw = (wrongKey ? other : pair).publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
  writeFileSync(join(app, "background.js"), `const SIG_PUBKEYS_B64 = ["${raw}"];\n`);
  const keyFile = join(dir, "signing");
  writeFileSync(keyFile, pair.privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
  const src = join(state, "filters.json");
  const publish = () => spawnSync("bash", [join(units, "publish.sh")], {
    encoding: "utf8", env: { PATH: process.env.PATH, ADBLOCK_FILTERS_APP: app, ADBLOCK_FILTERS_SRC: src, ADBLOCK_WWW: www, ADBLOCK_SIGNING_KEY: keyFile, ADBLOCK_FILTERS_ACCEPT: join(dir, "accept") },
  });
  const pub = (f) => (existsSync(join(www, f)) ? readFileSync(join(www, f), "utf8") : null);
  const valid = () => verify(null, readFileSync(join(www, "filters.json")), pair.publicKey, Buffer.from(pub("filters.json.sig"), "base64"));
  const old = () => { const t = config(OLD, []); writeFileSync(join(www, "filters.json"), t); writeFileSync(join(www, "filters.json.sig"), sign(null, Buffer.from(t), pair.privateKey).toString("base64")); return t; };
  return { dir, app, www, state, src, keyFile, publish, pub, valid, old, clean: () => rmSync(dir, { recursive: true, force: true }) };
}

test("publish: проверен файл → двойка с верен подпис; второ пускане — без промяна", { skip }, () => {
  const s = sandbox();
  s.old();
  writeFileSync(s.src, config(NEW));
  writeFileSync(join(s.dir, "accept"), "");
  const r = s.publish();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`публикувана версия ${NEW}`));
  assert.equal(s.pub("filters.json"), config(NEW));
  assert.ok(s.valid(), "подписът е за точно тези байтове");
  assert.ok(!existsSync(join(s.www, "filters.json.new")) && !existsSync(join(s.www, "filters.json.sig.new")));
  assert.match(s.publish().stdout, /без промяна/);
  assert.ok(!existsSync(join(s.dir, "accept")), "разрешението важи за един пуск");
  // чужд или повреден подпис до верния файл → подписва наново
  writeFileSync(join(s.www, "filters.json.sig"), "AAAA");
  assert.equal(s.publish().status, 0);
  assert.ok(s.valid());
  s.clean();
});

test("publish: при всеки провал старата двойка остава на място", { skip }, () => {
  const cases = {
    "по-стара версия": (s) => writeFileSync(s.src, config(OLD - 100)),
    "непознат ключ": (s) => writeFileSync(s.src, config(NEW, ["a.com"], { scriptlets: ["x"] })),
    "сменено ръчно поле": (s) => writeFileSync(s.src, config(NEW, ["a.com"], { cosmetic: ["body"] })),
    "защитен домейн": (s) => writeFileSync(s.src, config(NEW, ["youtube.com"])),
    "версия от бъдещето": (s) => writeFileSync(s.src, config(9999999999)),
    "канал вместо файл": (s) => execFileSync("mkfifo", [s.src]),
    "връзка към ключа": (s) => symlinkSync(s.keyFile, s.src),
    "не е JSON": (s) => writeFileSync(s.src, "root:x:0:0\n"),
    "над 1 MB": (s) => writeFileSync(s.src, config(NEW) + " ".repeat(1048577)),
    "връзка към друг файл": (s) => { writeFileSync(join(s.dir, "x.json"), config(NEW)); symlinkSync(join(s.dir, "x.json"), s.src); },
    "няма файл": () => {},
    "няма ключ за подпис": (s) => { writeFileSync(s.src, config(NEW)); rmSync(s.keyFile); },
    "няма достъп до проверката": (s) => { writeFileSync(s.src, config(NEW)); rmSync(join(s.app, "tools"), { recursive: true }); },
  };
  for (const [name, prepare] of Object.entries(cases)) {
    const s = sandbox();
    const before = s.old();
    prepare(s);
    assert.notEqual(s.publish().status, 0, name);
    assert.equal(s.pub("filters.json"), before, name);
    assert.ok(s.valid(), name);
    s.clean();
  }
});

test("publish: ключ, който разширението не познава, не подписва нищо", { skip }, () => {
  const s = sandbox({ wrongKey: true });
  const before = s.old();
  writeFileSync(s.src, config(NEW));
  const r = s.publish();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /SIG_PUBKEYS_B64/);
  assert.equal(s.pub("filters.json"), before);
  s.clean();
});

// --- деплоят
const script = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf8");
const fn = (name) => { const m = new RegExp(`^${name}\\(\\) \\{(?:[\\s\\S]*?\\n\\}|.*\\})$`, "m").exec(script); assert.ok(m, name); return m[0]; };

/** adblock_live_filters с пътищата на системата в пясъчника; `systemctl start` върши каквото прави услугата. */
function deploy({ generator, noNode = false, timerDisabled = false }) {
  const s = sandbox();
  s.old();
  const sys = join(s.dir, "sys"), bin = join(s.dir, "bin"), src = join(s.dir, "src");
  for (const d of ["usr", "etc", "default", "varlib"]) mkdirSync(join(sys, d), { recursive: true });
  mkdirSync(bin);
  for (const f of ["manifest.json", "background.js", "tools/live_filters.mjs", "lib/abp2dnr.js", "scriptlets/policy.js", "server/filters.json", "rules/lists.json"]) {
    mkdirSync(dirname(join(src, "adblock", f)), { recursive: true });
    cpSync(join(root, "adblock", f), join(src, "adblock", f));
  }
  cpSync(units, join(src, "deploy", "adblock-filters"), { recursive: true });
  const stub = (name, body) => { writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`); chmodSync(join(bin, name), 0o755); };
  const app = join(s.dir, "opt");
  if (timerDisabled) writeFileSync(join(sys, "etc", "adblock-filters.timer"), "");
  // пробният ключ трябва да е познат на копираното разширение
  stub("systemctl", `echo "systemctl $*" >> "${s.dir}/calls"\n[ "$1" = is-enabled ] && exit ${timerDisabled ? 1 : 0}\n[ "$1" = restart ] || exit 0\n${generator(s, join(sys, "varlib", "filters.json"))}\ncp "${s.app}/background.js" "${app}/background.js"\nADBLOCK_FILTERS_APP="${app}" ADBLOCK_FILTERS_SRC="${sys}/varlib/filters.json" ADBLOCK_WWW="${s.www}" ADBLOCK_SIGNING_KEY="${s.keyFile}" "${sys}/usr/adblock-filters-publish"`);
  stub("journalctl", "echo журнал");
  stub("chown", "exit 0");
  const body = fn("adblock_live_filters").replaceAll("/usr/local/sbin/", `${sys}/usr/`).replaceAll("/etc/systemd/system/", `${sys}/etc/`)
    .replaceAll("/etc/default/", `${sys}/default/`).replaceAll("/var/lib/adblock-filters/", `${sys}/varlib/`)
    .replace("command -v node", noNode ? "command -v няма-такъв" : "command -v node");
  const program = ["set -euo pipefail", 'warn() { echo "WARN $*"; }', body, fn("adblock_filters_version"),
    `if adblock_live_filters; then echo "OK $(adblock_filters_version "$ADBLOCK_WWW/filters.json")"; else echo "FAIL $(adblock_filters_version "$ADBLOCK_WWW/filters.json")"; fi`,
    `echo "липсващ $(adblock_filters_version "$ADBLOCK_WWW/nope.json")"`].join("\n");
  const r = spawnSync("bash", ["-c", program], { encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH}`, SRC: src, ADBLOCK_WWW: s.www, ADBLOCK_FILTERS_APP: app } });
  return { ...s, r, app, sys, calls: existsSync(join(s.dir, "calls")) ? readFileSync(join(s.dir, "calls"), "utf8") : "" };
}

test("autodeploy: инсталира копието, таймера и публикува подписаната двойка", { skip }, () => {
  const d = deploy({ generator: (s, out) => `cat > "${out}" <<'X'\n${config(NEW)}X` });
  assert.match(d.r.stdout, new RegExp(`OK ${NEW}`), d.r.stdout + d.r.stderr);
  assert.match(d.r.stdout, /липсващ 0/);
  assert.ok(d.valid());
  for (const f of ["manifest.json", "background.js", "tools/live_filters.mjs", "lib/abp2dnr.js", "scriptlets/policy.js", "server/filters.json", "rules/lists.json"]) assert.ok(existsSync(join(d.app, f)), f);
  assert.ok(!existsSync(d.app + ".new") && !existsSync(d.app + ".old"));
  assert.match(d.calls, /daemon-reload[\s\S]*enable --now adblock-filters\.timer[\s\S]*restart adblock-filters\.service/);
  assert.equal(readFileSync(join(d.sys, "default", "adblock-filters"), "utf8"), `ADBLOCK_WWW=${d.www}\n`);
  d.clean();
});

test("autodeploy: генераторът се провали → старата двойка остава, функцията казва „не“", { skip }, () => {
  const d = deploy({ generator: () => "exit 1" });
  assert.match(d.r.stdout, new RegExp(`FAIL ${OLD}`), d.r.stdout + d.r.stderr);
  assert.match(d.r.stdout, /журнал/);
  assert.ok(d.valid());
  d.clean();
});

test("autodeploy: спрян на ръка таймер остава спрян, но файлът се публикува", { skip }, () => {
  const d = deploy({ timerDisabled: true, generator: (s, out) => `cat > "${out}" <<'X'\n${config(NEW)}X` });
  assert.match(d.r.stdout, new RegExp(`WARN .*спрян на ръка[\\s\\S]*OK ${NEW}`), d.r.stdout + d.r.stderr);
  assert.ok(!/enable --now/.test(d.calls.replace(/is-enabled/g, "")));
  d.clean();
});

test("autodeploy: двойка, чийто подпис не е за файла, не се брои за публикувана", { skip }, () => {
  // publish.sh прекъснат между двете преименувания: файлът е новият, подписът — старият
  const d = deploy({ generator: (s, out) => `cat > "${out}" <<'X'\n${config(NEW)}X\ncp "${out}" "${s.www}/filters.json"; cp "${s.app}/background.js" "${join(s.dir, "opt")}/background.js"; exit 1` });
  assert.match(d.r.stdout, new RegExp(`FAIL ${NEW}`), d.r.stdout + d.r.stderr);
  d.clean();
});

test("autodeploy: без node на хоста нищо не се инсталира", { skip }, () => {
  const d = deploy({ generator: () => "exit 0", noNode: true });
  assert.match(d.r.stdout, new RegExp(`WARN adblock: няма node[\\s\\S]*FAIL ${OLD}`));
  assert.equal(d.calls, "");
  d.clean();
});

test("deploy_adblock: файлът от репото не се публикува върху по-нова версия", () => {
  const b = fn("deploy_adblock");
  const live = b.indexOf("adblock_live_filters || { daily=0; deploy_failed=1;"), newer = b.indexOf('-gt "$(adblock_filters_version "$d/filters.json")"'), old = b.indexOf('elif [ -f "$d/filters.json" ]; then');
  assert.ok(live > 0 && newer > live && old > newer, "ред: услугата → по-нова публикувана остава → старият път");
});

test("услугата: генераторът тича без права, ключът е само при publish.sh", () => {
  const u = readFileSync(join(units, "adblock-filters.service"), "utf8");
  assert.match(u, /^DynamicUser=yes$/m);
  assert.match(u, /^StateDirectory=adblock-filters$/m);
  assert.match(u, /^ExecStart=\/usr\/bin\/env node .*live_filters\.mjs --state/m);
  assert.deepEqual([...u.matchAll(/^Exec\w+=(\+?)(\S+)/gm)].filter((m) => m[1]).map((m) => m[2]), ["/usr/local/sbin/adblock-filters-publish"]);
  assert.match(readFileSync(join(units, "adblock-filters.timer"), "utf8"), /^OnCalendar=\*-\*-\* 05,17:/m);
});
