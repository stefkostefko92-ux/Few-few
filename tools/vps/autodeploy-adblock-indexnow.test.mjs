// autodeploy-adblock-indexnow.test.mjs — IndexNow ключът на adblock в autodeploy.sh.
// deploy_adblock публикува ключа (adblock/server/indexnow_key.txt) на ДВА адреса: /<key>.txt (keyLocation на
// indexnow_ping след деплоя) и /indexnow-key.txt (подразбирането на tools/seo/indexnow.mjs). Урок 18.12.2026:
// ръчният пинг без --key-location подаде keyLocation /indexnow-key.txt, който връщаше 404 — търсачките
// отхвърлят такова подаване. Тестът е ИЗПЪЛНИМ: реже реалните функции от скрипта и ги пуска с bash;
// `curl` е заглушка, която записва тялото на заявката.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, rmSync, chmodSync } from "node:fs";
import { execFileSync } from "node:child_process";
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

const KEY = "0123456789abcdef0123456789abcdef";

// keyContent: съдържанието на indexnow_key.txt (null = файлът липсва).
function run(keyContent) {
  const base = mkdtempSync(join(tmpdir(), "adblock-indexnow-"));
  const www = join(base, "www");
  const bin = join(base, "bin");
  const log = join(base, "curl.txt");
  const keyFile = join(base, "indexnow_key.txt");
  mkdirSync(www, { recursive: true });
  mkdirSync(bin, { recursive: true });
  if (keyContent !== null) writeFileSync(keyFile, keyContent);
  writeFileSync(join(bin, "curl"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nexit 0\n`);
  chmodSync(join(bin, "curl"), 0o755);
  const program = [
    "set -euo pipefail",
    'log() { :; }; ok() { echo "OK $*"; }; warn() { echo "WARN $*"; }',
    fn("adblock_indexnow_key"),
    fn("indexnow_ping"),
    `adblock_indexnow_key "${keyFile}" "${www}"`,
    'echo "INKEY=$INKEY"',
    'indexnow_ping "${INKEY:-}"',
  ].join("\n");
  const out = execFileSync("bash", ["-c", program], {
    encoding: "utf8",
    env: { PATH: `${bin}:${process.env.PATH}`, ADBLOCK_DOMAIN: "adblock.example.eu" },
  });
  const files = Object.fromEntries(readdirSync(www).map((f) => [f, readFileSync(join(www, f), "utf8")]));
  const curl = existsSync(log) ? readFileSync(log, "utf8") : "";
  rmSync(base, { recursive: true, force: true });
  return { out, files, curl };
}

test("валиден ключ → /<key>.txt и /indexnow-key.txt с ключа, пингът сочи /<key>.txt", () => {
  const { out, files, curl } = run(`${KEY}\n`);
  assert.deepEqual(files, { [`${KEY}.txt`]: KEY, "indexnow-key.txt": KEY });
  assert.match(out, new RegExp(`INKEY=${KEY}`));
  assert.match(curl, new RegExp(`"keyLocation":"https://adblock\\.example\\.eu/${KEY}\\.txt"`));
  assert.match(curl, /api\.indexnow\.org\/indexnow/);
});

test("интервали и нов ред около ключа се режат", () => {
  const { files } = run(`  ${KEY} \r\n`);
  assert.equal(files["indexnow-key.txt"], KEY);
  assert.equal(files[`${KEY}.txt`], KEY);
});

test("невалиден ключ → нищо не се публикува, без пинг", () => {
  for (const bad of ["../../etc/x", "short", "ключ-на-кирилица-123", "a".repeat(129), ""]) {
    const { out, files, curl } = run(`${bad}\n`);
    assert.deepEqual(files, {}, `ключ „${bad}“`);
    assert.match(out, /INKEY=\n/);
    assert.equal(curl, "", `ключ „${bad}“ не пингва`);
    assert.match(out, /WARN adblock: .* не е валиден IndexNow ключ/);
  }
});

test("липсващ indexnow_key.txt → нищо, без предупреждение и без пинг", () => {
  const { out, files, curl } = run(null);
  assert.deepEqual(files, {});
  assert.doesNotMatch(out, /WARN/);
  assert.equal(curl, "");
});

test("deploy_adblock публикува ключа през adblock_indexnow_key преди chmod на файловете", () => {
  const body = fn("deploy_adblock");
  const call = body.indexOf('adblock_indexnow_key "$d/indexnow_key.txt" "$ADBLOCK_WWW"');
  const chmod = body.indexOf('find "$ADBLOCK_WWW" -maxdepth 1 -type f -exec chmod 644');
  assert.ok(call > 0, "deploy_adblock вика adblock_indexnow_key");
  assert.ok(chmod > call, "chmod 644 идва след записа на ключовите файлове");
  assert.doesNotMatch(body, /INKEY=\$\(tr/, "старото вградено четене на ключа го няма");
});

test("ключът в репото е във формата на IndexNow", () => {
  const key = readFileSync(join(root, "adblock", "server", "indexnow_key.txt"), "utf8").trim();
  assert.match(key, /^[A-Za-z0-9-]{8,128}$/);
});
