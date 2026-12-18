// fetch-deploy-token.test.mjs — частно репо: токен само за четене за deploy/fetch-deploy.sh.
//
// Спецификация (приемни критерии):
//   A1  без файл с токен — както досега: codeload, без автентикация, без stdin към curl;
//   A2  с файл — REST API-то (`/repos/{репо}/tarball/{ref}`), токенът стига до curl САМО през
//       stdin (`--config -`), никога в argv (вижда се в `ps`) и без `--location-trusted`
//       (Authorization не тръгва към codeload при пренасочването);
//   A3  файл с лош собственик/права/вид → отказ ПРЕДИ мрежата, с пътя и командата за поправка;
//   A4  празно, многоредово или чуждо съдържание → отказ преди мрежата, съдържанието не се показва;
//   A5  токенът не излиза в изхода и не стига до средата на curl и autodeploy.sh;
//   A6  провал по HTTP кода: 401 · 403 · 404 казват различно нещо; без токен 404 подсказва файла.
//
// Фалшивият токен НЕ прилича на истински (нито ghp_, нито github_pat_) — иначе secret-scan гърми.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync, chmodSync, symlinkSync, chownSync } from "node:fs";
import { spawnSync, execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const path = join(root, "deploy", "fetch-deploy.sh");
const script = readFileSync(path, "utf8");
const tokenLoad = script.match(/^token_load\(\) \{\n[\s\S]*?^\}/m)?.[0];

const TOKEN = "fakeTokenForTests_0123456789abcdefABCDEF";
const DEFAULT_FILE = "/etc/few-few/github-token";

// ── token_load сама: върви и без root (собственикът се сравнява с този, който пуска) ──
function load(content, { mode = 0o600, kind = "file" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "fetch-tok-"));
  const f = join(dir, "github-token");
  try {
    if (kind === "file") { writeFileSync(f, content); chmodSync(f, mode); }
    if (kind === "dir") mkdirSync(f);
    if (kind === "link") { writeFileSync(join(dir, "real"), content); chmodSync(join(dir, "real"), 0o600); symlinkSync(join(dir, "real"), f); }
    const r = spawnSync("bash", ["-c",
      `set -euo pipefail\ndie() { printf '%s\\n' "$*" >&2; exit 1; }\nTOKEN=""\n${tokenLoad}\ntoken_load\n` +
      `if [ -z "$TOKEN" ]; then echo NONE; elif [ "$TOKEN" = "$EXPECT" ]; then echo SAME; else echo OTHER; fi`],
      { env: { PATH: "/usr/bin:/bin", GITHUB_TOKEN_FILE: f, EXPECT: TOKEN }, encoding: "utf8" });
    return { ...r, f };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("token_load съществува и пътят по подразбиране е /etc/few-few/github-token", () => {
  assert.ok(tokenLoad, "функцията token_load липсва");
  assert.ok(script.includes(`GITHUB_TOKEN_FILE="\${GITHUB_TOKEN_FILE:-${DEFAULT_FILE}}"`));
});

test("A1: няма файл → няма токен, без грешка", () => {
  const r = spawnSync("bash", ["-c", `set -euo pipefail\ndie() { exit 1; }\nTOKEN=""\n${tokenLoad}\ntoken_load\necho "[$TOKEN]"`],
    { env: { PATH: "/usr/bin:/bin", GITHUB_TOKEN_FILE: "/nonexistent/github-token" }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "[]");
});

test("A2: токен с нов ред, CRLF и интервали около него се чете чист", () => {
  for (const c of [`${TOKEN}\n`, `${TOKEN}\r\n`, `  ${TOKEN}  \n\n`, TOKEN]) {
    const r = load(c);
    assert.equal(r.status, 0, `${JSON.stringify(c)}: ${r.stderr}`);
    assert.equal(r.stdout.trim(), "SAME", JSON.stringify(c));
  }
  assert.equal(load(`${TOKEN}\n`, { mode: 0o400 }).stdout.trim(), "SAME", "400 също е само за собственика");
});

test("A3: права, които пускат други да четат → отказ с chmod 600 и пътя", () => {
  for (const mode of [0o644, 0o640, 0o604, 0o660, 0o606]) {
    const r = load(`${TOKEN}\n`, { mode });
    assert.equal(r.status, 1, mode.toString(8));
    assert.match(r.stderr, /chmod 600/);
    assert.ok(r.stderr.includes(r.f), "казва кой файл");
    assert.ok(!r.stderr.includes(TOKEN) && !r.stdout.includes(TOKEN), "токенът не излиза");
  }
});

test("A3: връзка или папка вместо файл → отказ", () => {
  for (const kind of ["link", "dir"]) {
    const r = load(`${TOKEN}\n`, { kind });
    assert.equal(r.status, 1, kind);
    assert.match(r.stderr, /обикновен файл/);
    assert.ok(!r.stderr.includes(TOKEN), "токенът не излиза");
  }
});

test("A4: празно, два реда, „Bearer …“, чужди знаци или твърде късо → отказ, съдържанието не се показва", () => {
  const cases = ["", "\n", `${TOKEN}\nвтори`, `Bearer ${TOKEN}`, `${TOKEN}$x`, "кирилица_".repeat(4), "short_123", `${TOKEN}"x`];
  for (const c of cases) {
    const r = load(c);
    assert.equal(r.status, 1, JSON.stringify(c));
    assert.match(r.stderr, /не прилича на GitHub токен/, JSON.stringify(c));
    assert.ok(!r.stderr.includes(TOKEN), `токенът не излиза: ${JSON.stringify(c)}`);
  }
});

// ── Целият скрипт с фалшив curl: иска root (проверката за root е преди тези стъпки) ──
const asRoot = process.getuid?.() === 0;

// Фалшивият curl записва argv, stdin (само при `--config -`) и средата си; пише в -o готов архив
// или парче; на `-w` отговаря с FAKE_HTTP; излиза с FAKE_RC.
const FAKE_CURL = `#!/bin/bash
log="$FAKE_LOG"; out=""; cfg=""; w=""
printf '%s\\n' "$@" > "$log/argv"
while [ $# -gt 0 ]; do
  case "$1" in -o) out="$2"; shift ;; -w) w="$2"; shift ;; --config|-K) cfg="$2"; shift ;; esac
  shift
done
[ "$cfg" = "-" ] && cat > "$log/stdin"
env > "$log/curl-env"
if [ -n "\${FAKE_TAR:-}" ]; then cp "$FAKE_TAR" "$out"; elif [ -n "$out" ]; then printf 'част' > "$out"; fi
[ -n "$w" ] && printf '%s' "\${FAKE_HTTP:-200}"
exit "\${FAKE_RC:-0}"
`;

function runFetch({ token, mode = 0o600, rc = 0, http = "200", tar = false, env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "fetch-tokrun-"));
  const bin = join(dir, "bin"), log = join(dir, "log"), arch = join(dir, "arch"), refs = join(dir, "refs");
  for (const d of [bin, log, arch, refs]) mkdirSync(d);
  writeFileSync(join(bin, "curl"), FAKE_CURL); chmodSync(join(bin, "curl"), 0o755);
  const tokenFile = join(dir, "github-token");
  if (token !== undefined) { writeFileSync(tokenFile, token); chmodSync(tokenFile, mode); }
  let fakeTar = "";
  if (tar) {
    // Формата на API архива: <собственик>-<репо>-<sha>/…; autodeploy.sh е мъниче, което записва средата си.
    const top = join(dir, "src", "stefkostefko92-ux-Few-few-abc1234", "deploy");
    mkdirSync(top, { recursive: true });
    writeFileSync(join(top, "autodeploy.sh"), `#!/bin/bash\nenv > "${log}/autodeploy-env"\necho "autodeploy ok"\n`);
    fakeTar = join(dir, "src.tar.gz");
    execFileSync("tar", ["-czf", fakeTar, "-C", join(dir, "src"), "stefkostefko92-ux-Few-few-abc1234"]);
  }
  try {
    const r = spawnSync("bash", [path], {
      env: {
        PATH: `${bin}:/usr/bin:/bin`, REF: "main", PROJECTS: "demo", ARCHIVE_DIR: arch, REF_STATE_DIR: refs, HOME: dir,
        MIN_FREE_MB: "1", GITHUB_TOKEN_FILE: tokenFile, FAKE_LOG: log, FAKE_RC: String(rc), FAKE_HTTP: http, FAKE_TAR: fakeTar, ...env,
      },
      encoding: "utf8",
    });
    const read = (n) => (existsSync(join(log, n)) ? readFileSync(join(log, n), "utf8") : null);
    return { ...r, argv: read("argv"), stdin: read("stdin"), curlEnv: read("curl-env"), adEnv: read("autodeploy-env"), refRecorded: existsSync(join(refs, "demo")) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const noRoot = !asRoot && "иска root";

test("A1: без токен — codeload, без --config и без stdin; 404 подсказва файла за токена", { skip: noRoot }, () => {
  const r = runFetch({ rc: 22, http: "404" });
  assert.equal(r.status, 1);
  const argv = r.argv.split("\n");
  assert.ok(argv.includes("https://codeload.github.com/stefkostefko92-ux/Few-few/tar.gz/main"), r.argv);
  assert.ok(!argv.includes("--config"), "без токен няма --config");
  assert.equal(r.stdin, null, "curl не чете stdin");
  assert.match(r.stderr, /GitHub няма stefkostefko92-ux\/Few-few@main \(HTTP 404\)/);
  assert.match(r.stderr, /частно/);
  assert.match(r.stderr, /github-token/);
});

test("A2+A5: с токен — API-то, токенът само през stdin, нито в argv, нито в изхода, нито в средата", { skip: noRoot }, () => {
  const r = runFetch({ token: `${TOKEN}\n`, tar: true });
  assert.equal(r.status, 0, r.stderr);
  const argv = r.argv.split("\n");
  assert.ok(argv.includes("https://api.github.com/repos/stefkostefko92-ux/Few-few/tarball/main"), r.argv);
  const i = argv.indexOf("--config");
  assert.ok(i >= 0 && argv[i + 1] === "-", "токенът идва през --config -");
  assert.ok(argv.some((a) => /^-[a-zA-Z]*L[a-zA-Z]*$/.test(a)), "следва пренасочването (-L)");
  assert.ok(!argv.includes("--location-trusted"), "Authorization не бива да стига до codeload");
  assert.equal(r.stdin, `header = "Authorization: Bearer ${TOKEN}"\n`);
  for (const [name, text] of [["argv", r.argv], ["stdout", r.stdout], ["stderr", r.stderr], ["средата на curl", r.curlEnv], ["средата на autodeploy.sh", r.adEnv]]) {
    assert.ok(text !== null, `${name} липсва`);
    assert.ok(!text.includes(TOKEN), `токенът е в ${name}`);
  }
  assert.match(r.stdout, /токен от .*github-token/, "казва, че свалянето е с токен");
  assert.match(r.stdout, /autodeploy ok/, "стига до autodeploy.sh");
  assert.ok(r.refRecorded, "пазачът на ref-а записва след успех");
});

test("A3: токен с права 644 → отказ ПРЕДИ curl", { skip: noRoot }, () => {
  const r = runFetch({ token: `${TOKEN}\n`, mode: 0o644 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /chmod 600/);
  assert.equal(r.argv, null, "curl не е пускан");
  assert.ok(!r.stderr.includes(TOKEN));
});

test("A3: токен, който не е на root → отказ с chown", { skip: noRoot }, () => {
  const dir = mkdtempSync(join(tmpdir(), "fetch-own-"));
  const f = join(dir, "github-token");
  try {
    writeFileSync(f, `${TOKEN}\n`); chmodSync(f, 0o600); chownSync(f, 65534, 65534);
    const r = runFetch({ env: { GITHUB_TOKEN_FILE: f } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /chown root:root/);
    assert.equal(r.argv, null, "curl не е пускан");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("A4: повреден токен → отказ преди curl, съдържанието не се показва", { skip: noRoot }, () => {
  const r = runFetch({ token: `Bearer ${TOKEN}\n` });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /не прилича на GitHub токен/);
  assert.equal(r.argv, null, "curl не е пускан");
  assert.ok(!r.stderr.includes(TOKEN));
});

test("A6: с токен 401 · 403 · 404 казват различна причина", { skip: noRoot }, () => {
  const t = { token: `${TOKEN}\n`, rc: 22 };
  const e401 = runFetch({ ...t, http: "401" }).stderr;
  assert.match(e401, /отказа токена \(HTTP 401\)/);
  assert.match(e401, /изтекъл/);
  const e403 = runFetch({ ...t, http: "403" }).stderr;
  assert.match(e403, /HTTP 403/);
  assert.match(e403, /Contents: Read-only/);
  const e404 = runFetch({ ...t, http: "404" }).stderr;
  assert.match(e404, /GitHub няма stefkostefko92-ux\/Few-few@main \(HTTP 404\)/);
  assert.match(e404, /Only select repositories/);
  for (const e of [e401, e403, e404]) assert.ok(!e.includes(TOKEN));
});

test("A6: с токен мрежовата грешка назовава и двата хоста", { skip: noRoot }, () => {
  const r = runFetch({ token: `${TOKEN}\n`, rc: 6, http: "000" });
  assert.match(r.stderr, /Връзката до api\.github\.com .*codeload\.github\.com падна \(curl код 6\)/);
});
