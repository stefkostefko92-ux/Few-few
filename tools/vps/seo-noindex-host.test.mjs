// seo-noindex-host.test.mjs — deploy/seo-noindex-host.py (apply/undo) срещу примерни nginx конфигурации.
//
// Прегледът на #551 (Low): (1) --undo махаше маркерите на ВСИЧКИ хостове, не само на подадения;
// (2) location с `include` на заглавия получаваше и копие на заглавията на server блока → двойни
// заглавия (HSTS ×2). Без python3 тестът се пропуска.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = join(root, "deploy", "seo-noindex-host.py");
const hasPy = (() => { try { execFileSync("python3", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();
const skip = !hasPy && "нужен е python3";

/** Вика apply/undo от скрипта (модул с тире в името → importlib). */
function py(fn, text, host, extra = {}) {
  const code = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("snh", sys.argv[1]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
a = json.loads(sys.stdin.read())
for k, v in a.get("includes", {}).items(): m.INCLUDE_ROOT = a["root"]
r = getattr(m, a["fn"])(a["text"], a["host"])
print(json.dumps(r))`;
  const r = spawnSync("python3", ["-I", "-B", "-c", code, script], { input: JSON.stringify({ fn, text, host, ...extra }), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const site = (host) => `server {
    listen 443 ssl;
    server_name ${host};
    add_header Strict-Transport-Security "max-age=31536000" always;
    location / {
        proxy_pass http://127.0.0.1:3000;
    }
}
`;

test("undo маха маркерите само на подадения хост", { skip }, () => {
  let text = site("a.example") + site("b.example");
  text = py("apply", text, "a.example");
  text = py("apply", text, "b.example");
  const out = py("undo", text, "a.example");
  const [a, b] = out.split("server {").slice(1);
  assert.doesNotMatch(a, /cs-seo-noindex/, "маркерите на a.example останаха");
  assert.match(b, /cs-seo-noindex/, "undo за a.example махна и b.example");
});

test("location с include на заглавия не получава копие на заглавията на server блока", { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), "snh-"));
  try {
    writeFileSync(join(dir, "headers.conf"), 'add_header Strict-Transport-Security "max-age=31536000" always;\n');
    const text = `server {
    listen 443 ssl;
    server_name a.example;
    add_header Strict-Transport-Security "max-age=31536000" always;
    location /api {
        include ${join(dir, "headers.conf")};
        proxy_pass http://127.0.0.1:3000;
    }
}
`;
    const out = py("apply", text, "a.example", { includes: { x: 1 }, root: dir });
    const loc = out.slice(out.indexOf("location /api"), out.indexOf("}", out.indexOf("location /api")));
    assert.equal((loc.match(/Strict-Transport-Security/g) || []).length, 0, "двойно HSTS в location с include");
    assert.match(loc, /X-Robots-Tag "noindex, follow"/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("location с include БЕЗ заглавия пак получава заглавията на server блока (HSTS не изчезва)", { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), "snh-"));
  try {
    writeFileSync(join(dir, "proxy.conf"), "proxy_set_header Host $host;\n");
    const text = `server {
    listen 443 ssl;
    server_name a.example;
    add_header Strict-Transport-Security "max-age=31536000" always;
    location /api {
        include ${join(dir, "proxy.conf")};
        proxy_pass http://127.0.0.1:3000;
    }
}
`;
    const out = py("apply", text, "a.example", { includes: { x: 1 }, root: dir });
    const loc = out.slice(out.indexOf("location /api"), out.indexOf("}", out.indexOf("location /api")));
    assert.match(loc, /Strict-Transport-Security/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
