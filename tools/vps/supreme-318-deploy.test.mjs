// supreme-318-deploy.test.mjs — деплой на Supreme 3.18.0 (VP1, VP2/VP7, VP4, KI; 17.12.2026).
//
// Тестовете са ИЗПЪЛНИМИ: пускат истинските скриптове с bash; docker (и gpg в пробата) са заглушени,
// а пробата на ключа минава през истинския backend/src/lib/textAtRest.js с node.
//   VP1  — deploy.sh пуска `agency-sunset.mjs --check` СЛЕД билда и ПРЕДИ `docker compose up -d`, с
//          вдигнат postgres (без пресъздаване), и спира без ENCRYPTION_KEY от 64 hex знака.
//   VP2  — supreme_rollback_hint не предлага откат на кода и SKIP_SCHEMA_CHECK след v65.
//   VP7  — подсказката винаги печата двете проверки само за четене (лог на entrypoint + _prisma_migrations).
//   VP4  — restore-drill.sh отваря 1 запечатан ред (`enc1:`) от възстановената база с живия ключ.
//   KI   — коментарът за Redis в docker-compose.yml не обещава host порт, който го няма.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, existsSync, rmSync, symlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SUP = join(root, "SupremeDiscordBot");
const DEPLOY_SH = join(SUP, "deploy.sh");
const DRILL_SH = join(SUP, "deploy", "restore-drill.sh");
const AUTODEPLOY = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf8");
const fn = (name) => {
  const m = AUTODEPLOY.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}`, "m"));
  assert.ok(m, `функцията ${name} съществува`);
  return m[0];
};
const bases = [];
after(() => { for (const b of bases) rmSync(b, { recursive: true, force: true }); });
const tmp = (p) => { const d = mkdtempSync(join(tmpdir(), p)); bases.push(d); return d; };
const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : "");

// Фалшиви ключове — сглобени по време на изпълнение (никакъв литерал, който прилича на тайна).
const KEY = ["0123456789abcdef"].map((s) => s.repeat(4)).join("");
const OTHER_KEY = ["fedcba9876543210"].map((s) => s.repeat(4)).join("");

// ═══ VP2 / VP7 — supreme_rollback_hint ═══════════════════════════════════════
function hint({ running = true, v65 = "1" } = {}) {
  const base = tmp("supreme-hint-");
  const bin = join(base, "bin"); const log = join(base, "docker.log");
  const rel = join(base, "releases", "20261217-120000", "few-few-main");
  mkdirSync(bin); mkdirSync(join(rel, "deploy"), { recursive: true });
  writeFileSync(join(rel, "deploy", "autodeploy.sh"), "# заглушка\n");
  symlinkSync(rel, join(base, "current"));
  writeFileSync(join(bin, "docker"), [
    "#!/bin/sh",
    `printf 'docker %s\\n' "$*" >> "${log}"`,
    'case "$1" in',
    `  ps) ${running ? "echo supremebot_postgres" : ":"} ;;`,
    `  exec) case "$*" in *_prisma_migrations*20261221000000_v65_agency_removal*) printf '%s\\n' '${v65}' ;; esac ;;`,
    "esac",
    "",
  ].join("\n"), { mode: 0o755 });
  const cfg = [
    "set -euo pipefail",
    `export PATH="${bin}:${process.env.PATH}"`,
    `CURRENT_LINK="${join(base, "current")}"`, `SUPREME_ENV_DIR="${join(base, "shared")}"`,
    'log(){ echo "LOG $*"; }; ok(){ echo "OK $*"; }; warn(){ echo "WARN $*"; }',
    fn("supreme_rollback_hint"),
    'supreme_rollback_hint "/няма"',
  ].join("\n");
  const r = spawnSync("bash", ["-c", cfg], { encoding: "utf8" });
  return { out: r.stdout + r.stderr, rc: r.status, docker: read(log) };
}

const CHECKS = [
  "docker logs supremebot_backend 2>&1 | grep '\\[entrypoint\\]' | tail",
  "SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY started_at DESC LIMIT 3",
];

test("VP2: v65 е приложена → предупреждение „само напред“, БЕЗ команда за откат на кода и БЕЗ SKIP_SCHEMA_CHECK", () => {
  const { out, rc, docker } = hint({ v65: "1" });
  assert.equal(rc, 0, out);
  assert.match(out, /след v65 откат на кода към <3\.18\.0 не се поддържа — само hotfix напред или restore на pre-deploy дъмпа \(виж SupremeDiscordBot\/deploy\/RELEASE-3\.18\.0\.md\)/);
  assert.doesNotMatch(out, /SKIP_SCHEMA_CHECK/, "след v65 SKIP_SCHEMA_CHECK води до P2022 на всяка заявка");
  assert.doesNotMatch(out, /Откат на КОДА:\s+sudo/, "командата за откат на кода не се предлага");
  // Само четене: единственото docker извикване е ps и SELECT.
  for (const line of docker.trim().split("\n")) assert.match(line, /^docker (ps |exec supremebot_postgres .*SELECT )/, line);
});

test("VP2: v65 НЕ е приложена → старата подсказка (откат на кода + SKIP_SCHEMA_CHECK за <3.5.0) остава", () => {
  const { out, rc } = hint({ v65: "0" });
  assert.equal(rc, 0, out);
  assert.match(out, /Откат на КОДА:\s+sudo RELEASE_DIR=.* PROJECTS='SupremeDiscordBot' bash /);
  assert.match(out, /SKIP_SCHEMA_CHECK=1/);
  assert.doesNotMatch(out, /не се поддържа/);
});

test("VP2: не може да се провери (базата не върви) → без SKIP_SCHEMA_CHECK, с указание първо да се провери v65", () => {
  const { out, rc } = hint({ running: false });
  assert.equal(rc, 0, out);
  assert.doesNotMatch(out, /SKIP_SCHEMA_CHECK/);
  assert.match(out, /v65/);
});

for (const v65 of ["1", "0"]) {
  test(`VP7: двете проверки само за четене се печатат винаги (v65=${v65})`, () => {
    const { out } = hint({ v65 });
    for (const c of CHECKS) assert.ok(out.includes(c), `липсва: ${c}\n${out}`);
  });
}
test("VP7: проверките се печатат и когато базата не върви", () => {
  const { out } = hint({ running: false });
  for (const c of CHECKS) assert.ok(out.includes(c), `липсва: ${c}`);
});

test("VP2: bash -n на deploy/autodeploy.sh", () => {
  const r = spawnSync("bash", ["-n", join(root, "deploy", "autodeploy.sh")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

// ═══ VP1 — SupremeDiscordBot/deploy.sh ═══════════════════════════════════════
const ENV_LINE = (v) => `ENCRYPTION_KEY=${v}\n`;
function deployLayout({ encLine = ENV_LINE(`"${KEY}"`), checkRc = 0, pgRc = 0, marker = true } = {}) {
  const d = tmp("supreme-deploy-");
  const bin = join(d, ".bin"); const log = join(d, ".docker.log");
  mkdirSync(bin); mkdirSync(join(d, "backend", "scripts"), { recursive: true });
  mkdirSync(join(d, "bot")); mkdirSync(join(d, "frontend"));
  copyFileSync(DEPLOY_SH, join(d, "deploy.sh"));
  writeFileSync(join(d, "backend", ".env"), `SESSION_SECRET=x\n${encLine}DISCORD_CLIENT_ID=1\n`);
  writeFileSync(join(d, "bot", ".env"), "BOT_TOKEN=x\n");
  writeFileSync(join(d, "frontend", ".env"), "VITE_CLIENT_ID=1\n");
  writeFileSync(join(d, ".env"), "POSTGRES_PASSWORD=x\n");
  writeFileSync(join(d, "backend", "scripts", "agency-sunset.mjs"),
    marker ? 'const P = "[agency-sunset:check]";\nif (process.argv.includes("--check")) {}\n' : "// без режим за проверка\n");
  writeFileSync(join(bin, "docker"), [
    "#!/bin/sh",
    `printf '%s\\n' "docker $*" >> "${log}"`,
    'case "$*" in',
    `  "compose up -d --no-recreate --wait postgres") exit ${pgRc} ;;`,
    `  "compose run "*) echo "[agency-sunset:check] заглушка"; exit ${checkRc} ;;`,
    "  \"inspect -f {{.State.Health.Status}} \"*) echo healthy ;;",
    "esac",
    "exit 0",
    "",
  ].join("\n"), { mode: 0o755 });
  return { d, log };
}
function deploy(L) {
  const r = spawnSync("bash", ["deploy.sh"], { cwd: L.d, encoding: "utf8",
    env: { ...process.env, PATH: `${join(L.d, ".bin")}:${process.env.PATH}`, SUPREME_SKIP_INDEXNOW: "1" } });
  const calls = read(L.log).trim().split("\n").filter(Boolean);
  return { rc: r.status, out: r.stdout + r.stderr, calls };
}
const RUN_CHECK = "docker compose run --rm --no-deps -T --entrypoint node backend scripts/agency-sunset.mjs --check";
const UP_PG = "docker compose up -d --no-recreate --wait postgres";
const UP_ALL = "docker compose up -d";

test("VP1: ред — билд → postgres (без пресъздаване, изчакан) → agency-sunset --check → `up -d`", () => {
  const L = deployLayout();
  const { rc, out, calls } = deploy(L);
  assert.equal(rc, 0, out + calls.join("\n"));
  const at = (s) => calls.indexOf(s);
  const build = calls.findIndex((c) => c.startsWith("docker compose build"));
  assert.ok(build >= 0, calls.join("\n"));
  assert.ok(at(UP_PG) > build, `postgres се вдига след билда:\n${calls.join("\n")}`);
  assert.ok(at(RUN_CHECK) > at(UP_PG), `проверката е след postgres:\n${calls.join("\n")}`);
  assert.ok(at(UP_ALL) > at(RUN_CHECK), `up -d е след проверката:\n${calls.join("\n")}`);
});

test("VP1: --check връща 1 → изход 1, ясна причина, `up -d` и пресъздаване НЕ се пускат", () => {
  const L = deployLayout({ checkRc: 1 });
  const { rc, out, calls } = deploy(L);
  assert.equal(rc, 1, out);
  assert.match(out, /\[deploy\] agency-sunset --check се провали — старите контейнери не са пипани/);
  assert.ok(!calls.includes(UP_ALL), calls.join("\n"));
  assert.ok(!calls.some((c) => c.includes("--force-recreate")), calls.join("\n"));
});

test("VP1: postgres не става здрав → изход 1 преди проверката и преди `up -d`", () => {
  const L = deployLayout({ pgRc: 1 });
  const { rc, out, calls } = deploy(L);
  assert.equal(rc, 1, out);
  assert.ok(!calls.includes(RUN_CHECK) && !calls.includes(UP_ALL), calls.join("\n"));
});

test("VP1: agency-sunset.mjs без режим --check → изход 1, скриптът НЕ се пуска (без него той би насрочил края в Stripe)", () => {
  const L = deployLayout({ marker: false });
  const { rc, out, calls } = deploy(L);
  assert.equal(rc, 1, out);
  assert.ok(!calls.some((c) => c.includes("agency-sunset")), calls.join("\n"));
  assert.ok(!calls.includes(UP_ALL));
});

for (const [name, encLine] of [
  ["в кавички (форматът на .env.example)", ENV_LINE(`"${KEY}"`)],
  ["без кавички", ENV_LINE(KEY)],
  ["в единични кавички", ENV_LINE(`'${KEY}'`)],
]) {
  test(`VP1: ENCRYPTION_KEY от 64 hex ${name} → приет`, () => {
    const { rc, out } = deploy(deployLayout({ encLine }));
    assert.equal(rc, 0, out);
  });
}
for (const [name, encLine] of [
  ["липсва", ""],
  ["празен", ENV_LINE('""')],
  ["63 знака", ENV_LINE(KEY.slice(1))],
  ["не е hex", ENV_LINE(KEY.slice(1) + "z")],
  ["последният ред печели (docker env_file) — валиден, после празен", ENV_LINE(KEY) + ENV_LINE("")],
]) {
  test(`VP1: ENCRYPTION_KEY ${name} → изход 1 преди всяко docker извикване, стойността не се печата`, () => {
    const { rc, out, calls } = deploy(deployLayout({ encLine }));
    assert.equal(rc, 1, out);
    assert.match(out, /ENCRYPTION_KEY/);
    assert.deepEqual(calls, [], "нищо не е билдвано и пипано");
    assert.ok(!out.includes(KEY.slice(1, 40)), "ключът не се печата");
  });
}

test("VP1: bash -n на SupremeDiscordBot/deploy.sh", () => {
  const r = spawnSync("bash", ["-n", DEPLOY_SH], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

// ═══ VP4 — restore-drill.sh: пробата на ключа ═══════════════════════════════
const PLAIN = "таен текст от тикет " + Date.now();
async function sealed() {
  const prev = process.env.ENCRYPTION_KEY;
  process.env.ENCRYPTION_KEY = KEY;
  try {
    const { sealText } = await import(pathToFileURL(join(SUP, "backend", "src", "lib", "textAtRest.js")).href);
    return sealText(PLAIN);
  } finally {
    if (prev === undefined) delete process.env.ENCRYPTION_KEY; else process.env.ENCRYPTION_KEY = prev;
  }
}
function drill({ cipher, key = KEY, backendUp = true }) {
  const base = tmp("supreme-drill-");
  const bin = join(base, "bin"); const compose = join(base, "compose"); const log = join(base, "docker.log");
  for (const p of [bin, compose, join(base, "backups")]) mkdirSync(p);
  const archive = join(base, "backups", "supreme-20261217-0300.dump.gpg");
  writeFileSync(archive, "PGDMP-заглушка");
  writeFileSync(join(base, "pass"), "парола-за-теста");
  writeFileSync(join(base, "cipher"), cipher ?? "");
  writeFileSync(join(bin, "id"), "#!/bin/sh\necho 0\n", { mode: 0o755 });
  writeFileSync(join(bin, "gpg"), "#!/bin/sh\nfor a; do last=$a; done\ncat \"$last\"\n", { mode: 0o755 });
  // docker compose exec -T <svc> …: postgres отговаря на заявките; backend пуска ИСТИНСКИЯ node в
  // backend/ (WORKDIR /app в образа) с подадения ключ — така пробата върви през реалния textAtRest.js.
  writeFileSync(join(bin, "docker"), [
    "#!/bin/sh",
    `printf '%s\\n' "docker $*" >> "${log}"`,
    '[ "$1 $2 $3" = "compose exec -T" ] || exit 0',
    'svc="$4"; shift 4',
    'if [ "$svc" = backend ]; then',
    `  ${backendUp ? "" : "echo 'service \"backend\" is not running' >&2; exit 1"}`,
    `  cd "${join(SUP, "backend")}" && ENCRYPTION_KEY="${key}" exec "$@"`,
    "fi",
    'case "$*" in',
    "  *printenv*) : ;;",
    "  *pg_restore*) cat >/dev/null ;;",
    "  *enc1:*) cat " + JSON.stringify(join(base, "cipher")) + "; echo ;;",
    "  *information_schema.tables*) echo 30 ;;",
    "  *'count(*) FROM servers'*) echo 4 ;;",
    "  *max*) echo 2026-12-17 ;;",
    "  *) echo 1 ;;",
    "esac",
    "",
  ].join("\n"), { mode: 0o755 });
  const r = spawnSync("bash", [DRILL_SH], { encoding: "utf8", env: { ...process.env,
    PATH: `${bin}:${process.env.PATH}`, COMPOSE_DIR: compose, BACKUP_DIR: join(base, "backups"),
    PASSPHRASE_FILE: join(base, "pass"), DRILL_LOG: join(base, "drills.log"), GNUPGHOME: join(base, "g") } });
  return { rc: r.status, out: r.stdout + r.stderr, trail: read(join(base, "drills.log")) };
}

test("VP4: запечатан ред се отваря с живия ключ → репетицията минава; открит текст не се печата", async () => {
  const c = await sealed();
  assert.match(c, /^enc1:/);
  const { rc, out, trail } = drill({ cipher: c });
  assert.equal(rc, 0, out);
  assert.match(out, /ENCRYPTION_KEY/);
  assert.match(trail, /\tОК\t.*ключ=ok/);
  assert.ok(!out.includes(PLAIN) && !trail.includes(PLAIN), "откритият текст не излиза");
  assert.ok(!out.includes(c.slice(5, 40)), "и шифротекстът не се печата");
});

test("VP4: друг ключ (openText → null) → die, следата е ПРОВАЛ", async () => {
  const { rc, out, trail } = drill({ cipher: await sealed(), key: OTHER_KEY });
  assert.equal(rc, 1, out);
  assert.match(out, /ENCRYPTION_KEY/);
  assert.match(trail, /\tПРОВАЛ\t/);
  assert.ok(!out.includes(PLAIN));
});

test("VP4: backend не върви → die (ключът не може да се провери = неуспешна репетиция)", async () => {
  const { rc, trail } = drill({ cipher: await sealed(), backendUp: false });
  assert.equal(rc, 1);
  assert.match(trail, /\tПРОВАЛ\t/);
});

test("VP4: в бекъпа няма запечатан ред → предупреждение, репетицията не пада", () => {
  const { rc, out, trail } = drill({ cipher: "" });
  assert.equal(rc, 0, out);
  assert.match(out, /няма запечатан ред/);
  assert.match(trail, /\tОК\t.*ключ=няма-ред/);
});

test("VP4: bash -n на restore-drill.sh", () => {
  const r = spawnSync("bash", ["-n", DRILL_SH], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

// ═══ KI — коментарът за Redis ═══════════════════════════════════════════════
test("KI: коментарът за паролата на Redis не обещава host порт 127.0.0.1:6381 (няма такъв от 23.10.2026)", () => {
  const compose = readFileSync(join(SUP, "docker-compose.yml"), "utf8");
  const redis = compose.slice(compose.indexOf("  redis:\n"), compose.indexOf("  backend:\n"));
  assert.doesNotMatch(redis, /127\.0\.0\.1:6381/);
  assert.match(redis, /всеки друг контейнер в мрежата supremebot/);
  assert.doesNotMatch(redis, /^\s+ports:/m, "Redis няма публикуван порт");
});

// ═══ Документите на релийза ═════════════════════════════════════════════════
test("VP4/RELEASE: BACKUP.md казва, че ENCRYPTION_KEY се пази офлайн, отделно от паролата на дъмповете", () => {
  const b = readFileSync(join(SUP, "deploy", "BACKUP.md"), "utf8");
  assert.match(b, /ENCRYPTION_KEY/);
  assert.match(b, /офлайн/);
  assert.match(b, /отделно от паролата/);
});

test("RELEASE-3.18.0.md: без заместители в блоковете за копиране; командите съвпадат със скриптовете", () => {
  const p = join(SUP, "deploy", "RELEASE-3.18.0.md");
  assert.ok(existsSync(p), "файлът съществува");
  const md = readFileSync(p, "utf8");
  const blocks = [...md.matchAll(/```bash\n([\s\S]*?)```/g)].map((m) => m[1]).join("\n");
  assert.ok(blocks.length > 0);
  assert.doesNotMatch(blocks, /<[a-zа-я_ -]+>|\bCHANGE_?ME\b|\bXXX\b|PASTE_|YOUR_/i, "нула заместители");
  assert.match(blocks, /PROJECTS="SupremeDiscordBot" bash \/opt\/few-few\/current\/deploy\/fetch-deploy\.sh/);
  assert.match(blocks, /node scripts\/seal-at-rest\.mjs/);
  assert.ok(existsSync(join(SUP, "backend", "scripts", "seal-at-rest.mjs")));
  assert.match(blocks, /express_sessions/);
  assert.match(blocks, /appendonly/);
  assert.doesNotMatch(blocks, /grep[^\n]*ENCRYPTION_KEY[^\n]*\| *cat|echo "\$ENCRYPTION_KEY|printenv ENCRYPTION_KEY/, "ключът не се печата");
});

// ─── Кръг 2 (решение на собственика 17.12.2026: „deploy today“, всичко както агентите предложиха) ───
const RELEASE_MD = () => readFileSync(join(SUP, "deploy", "RELEASE-3.18.0.md"), "utf8");
const BLOCKS = (md) => [...md.matchAll(/```bash\n([\s\S]*?)```/g)].map((m) => m[1]);

test("RELEASE (17.12): без чакане на известия; v67 в миграциите; MO3 в --check; ключът след деплоя; магазинът", () => {
  const md = RELEASE_MD();
  assert.doesNotMatch(md, /14 дни|известието е пратено/, "без условие за чакане на известието");
  assert.match(md, /20261223000000_v67_audit_free_text/);
  assert.match(md, /--check[\s\S]{0,400}(фактур)/, "--check печата броя фактури за анулиране (MO3)");
  assert.match(md, /key_mismatch[\s\S]{0,300}не продължавай/i);
  const blocks = BLOCKS(md).join("\n");
  assert.match(blocks, /http:\/\/127\.0\.0\.1:8080\/api\/health/, "проверка на health след деплоя");
  assert.match(blocks, /curl -fsS http:\/\/127\.0\.0\.1:8080\/api\/billing\/config/);
  assert.match(blocks, /DISCORD_CLIENT_ID\|DISCORD_SKU_PREMIUM\|DISCORD_SKU_WHITELABEL/, "имената от missingDiscordBillingConfig");
  // Решение на собственика (22.12.2026, „без шоп сме все още“): магазинът не е условие, флагът е в командата.
  assert.match(blocks, /sudo SMOKE_ALLOW_BILLING_UNCONFIGURED=1 PROJECTS="SupremeDiscordBot" bash \/opt\/few-few\/current\/deploy\/fetch-deploy\.sh/);
  assert.doesNotMatch(md, /Без `SMOKE_ALLOW_BILLING_UNCONFIGURED=1`/);
  assert.doesNotMatch(md, /nginx\.conf` не се пипа/, "VP5 вече е в контейнерния nginx.conf");
  assert.match(md, /set_real_ip_from/);
});

test("README (Supreme): VP5 — контейнерният nginx.conf вече взима IP от X-Forwarded-For", () => {
  const r = readFileSync(join(root, "deploy", "README.md"), "utf8");
  assert.doesNotMatch(r, /`frontend\/nginx\.conf` не се пипа/);
  assert.match(r, /set_real_ip_from/);
});

// Блокът за хоста се пуска НАИСТИНА: пътищата се пренасочват към временна папка, а
// nginx и systemctl са заглушки, които пишат извикванията си.
const hostBlock = () => {
  const b = BLOCKS(RELEASE_MD()).find((x) => /access_log off; # VP5 3\.18\.0/.test(x) && /nginx -t/.test(x));
  assert.ok(b, "има блок за access_log off на хоста");
  return b;
};
const VHOST = "server {\n    listen 443 ssl;\n    server_name supremebot.carbonstealth.eu;\n    location / { proxy_pass http://127.0.0.1:8080; }\n}\n";
const runHost = (setup, { nginxT = 0 } = {}) => {
  const d = tmp("sup-vhost-");
  for (const p of ["etc/nginx/sites-available", "etc/nginx/sites-enabled", "etc/nginx/conf.d", "root", "bin"]) mkdirSync(join(d, p), { recursive: true });
  setup(d);
  for (const n of ["nginx", "systemctl"]) {
    writeFileSync(join(d, "bin", n), `#!/bin/sh\necho "${n} $*" >> "${d}/calls"\n[ "${n} $1" = "nginx -t" ] && exit ${nginxT}\nexit 0\n`, { mode: 0o755 });
  }
  const script = hostBlock().replaceAll("sudo bash", "bash").replaceAll("/etc/nginx", `${d}/etc/nginx`).replaceAll("/root/", `${d}/root/`);
  const r = spawnSync("bash", ["-c", script], { encoding: "utf8", env: { ...process.env, PATH: `${d}/bin:${process.env.PATH}` } });
  return { d, r, calls: read(join(d, "calls")) };
};
const enable = (d, name = "supremebot") => {
  writeFileSync(join(d, "etc/nginx/sites-available", name), VHOST);
  symlinkSync(join(d, "etc/nginx/sites-available", name), join(d, "etc/nginx/sites-enabled", name));
};

test("VP5 хост: access_log off след server_name, симлинкът остава, бекъп, nginx -t → reload; второ пускане не пипа нищо", () => {
  const { d, r, calls } = runHost((d) => enable(d));
  assert.equal(r.status, 0, r.stderr);
  const f = read(join(d, "etc/nginx/sites-available/supremebot"));
  assert.match(f, /server_name supremebot\.carbonstealth\.eu;\n    access_log off; # VP5 3\.18\.0\n/);
  assert.equal(read(join(d, "root/nginx-supreme-vhost-before-3.18.0.conf")), VHOST, "бекъп на оригинала");
  assert.match(calls, /nginx -t\nsystemctl reload nginx/);
  // Второ пускане на същата папка: само „вече има“, нищо не се добавя и не се презарежда.
  const script = hostBlock().replaceAll("sudo bash", "bash").replaceAll("/etc/nginx", `${d}/etc/nginx`).replaceAll("/root/", `${d}/root/`);
  rmSync(join(d, "calls"));
  const r2 = spawnSync("bash", ["-c", script], { encoding: "utf8", env: { ...process.env, PATH: `${d}/bin:${process.env.PATH}` } });
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal((read(join(d, "etc/nginx/sites-available/supremebot")).match(/access_log off;/g) || []).length, 1);
  assert.equal(read(join(d, "calls")), "");
});

test("VP5 хост: nginx -t пада → файлът е върнат байт по байт, без reload, изход 1", () => {
  const { d, r, calls } = runHost((d) => enable(d), { nginxT: 1 });
  assert.equal(r.status, 1);
  assert.equal(read(join(d, "etc/nginx/sites-available/supremebot")), VHOST);
  assert.doesNotMatch(calls, /reload/);
});

for (const [name, setup] of [
  ["няма включен сайт-блок (само в sites-available)", (d) => writeFileSync(join(d, "etc/nginx/sites-available/supremebot"), VHOST)],
  ["два файла с домейна", (d) => { enable(d); writeFileSync(join(d, "etc/nginx/conf.d/dup.conf"), VHOST); }],
]) {
  test(`VP5 хост: ${name} → изход 1, нищо не е пипнато и не е извикано`, () => {
    const { d, r, calls } = runHost(setup);
    assert.equal(r.status, 1);
    assert.equal(calls, "");
    assert.equal(read(join(d, "etc/nginx/sites-available/supremebot")), VHOST);
    assert.equal(existsSync(join(d, "root/nginx-supreme-vhost-before-3.18.0.conf")), false);
  });
}

// ─── LR4 / LR3 / LR8 — условия ПРЕДИ деплоя (17.12.2026) ────────────────────
test("LR4: логът на хост проксито (бившия §5) е ПРЕДИ командата за деплой и е условие", () => {
  const md = RELEASE_MD();
  const iHost = md.indexOf("access_log off; # VP5 3.18.0");
  const iCheck = md.indexOf("sudo grep -rlsF 'supremebot.carbonstealth.eu' /etc/nginx /etc/caddy");
  const iDeploy = md.indexOf('PROJECTS="SupremeDiscordBot" bash /opt/few-few/current/deploy/fetch-deploy.sh');
  const iSec2 = md.indexOf("\n## 2. Деплой\n");
  for (const [n, i] of [["блокът на хоста", iHost], ["проверката само за четене", iCheck], ["командата за деплой", iDeploy], ["раздел 2", iSec2]]) assert.ok(i > 0, n);
  assert.ok(iCheck < iSec2 && iHost < iSec2, "проверката и промяната на хоста са в раздел 1");
  assert.ok(iHost < iDeploy && iCheck < iDeploy, "преди командата за деплой");
  assert.match(md.slice(0, iSec2), /\*\*1\.7\. Обратният прокси на хоста[^\n]*условие преди деплоя/);
  assert.match(md.slice(0, iSec2), /Задължително ПРЕДИ деплоя/);
  assert.doesNotMatch(md, /може преди или след него/, "вече не е „независимо от деплоя“");
  assert.match(md.slice(0, md.indexOf("## 1.")), /1\.7 \(логът на хост проксито\)/, "в условията за деплой");
});

const gateBlock = () => {
  const b = BLOCKS(RELEASE_MD()).find((x) => /BEGIN READ ONLY/.test(x));
  assert.ok(b, "има блок с BEGIN READ ONLY");
  return b;
};

test("LR3/LR8: §1.1 гейтът без клиенти — само четене, четирите броя, услуга/потребител/база от compose", () => {
  const md = RELEASE_MD();
  const g = gateBlock();
  const iGate = md.indexOf(g);
  assert.ok(iGate > md.indexOf("**1.1. Гейт без клиенти**") && iGate < md.indexOf("**1.2. "), "блокът е в 1.1");
  assert.ok(iGate < md.indexOf("\n## 2. Деплой\n"), "преди деплоя");
  assert.match(g, /^sudo docker compose -f \/opt\/few-few\/current\/SupremeDiscordBot\/docker-compose\.yml exec -T postgres psql -v ON_ERROR_STOP=1 -U "bot" -d "discordbot" -Atx -c "BEGIN READ ONLY; /);
  assert.match(g, /; COMMIT;"\n$/);
  assert.doesNotMatch(g, /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|COPY|VACUUM)\b/i, "нула запис");
  assert.doesNotMatch(g, /PASSWORD|PGPASSWORD/, "не чете парола");
  for (const n of ["paid_servers", "live_agencies", "logged_in_users", "custom_bots_without_plan"]) assert.match(g, new RegExp(`AS ${n}\\b`), n);
  // Услуга, потребител и база — същите като в compose и .env.example.
  const compose = readFileSync(join(SUP, "docker-compose.yml"), "utf8");
  assert.match(compose, /^  postgres:\n/m);
  assert.match(compose, /POSTGRES_USER: \$\{POSTGRES_USER:-bot\}/);
  assert.match(compose, /POSTGRES_DB: \$\{POSTGRES_DB:-discordbot\}/);
  const ex = readFileSync(join(SUP, ".env.example"), "utf8");
  assert.match(ex, /^POSTGRES_USER=bot$/m);
  assert.match(ex, /^POSTGRES_DB=discordbot$/m);
  // Таблици и колони — с кавички, както ги създава Prisma.
  const schema = readFileSync(join(SUP, "backend", "prisma", "schema.prisma"), "utf8");
  for (const t of ["servers", "users", "sessions", "express_sessions"]) assert.match(schema, new RegExp(`@@map\\("${t}"\\)`), t);
  for (const c of ["isPremium", "planSource", "customBotToken", "botRemovedAt", "globalRole", "userId"]) assert.match(schema, new RegExp(`^\\s+${c}\\s`, "m"), c);
  assert.doesNotMatch(schema, /lastLoginAt/, "поле lastLoginAt няма — входът се брои по сесиите");
  const mig = readFileSync(join(SUP, "backend", "prisma", "migrations", "20260709000000_v27_tiers_agency_discord", "migration.sql"), "utf8");
  assert.match(mig, /CREATE TABLE "agencies"[\s\S]*"active" BOOLEAN/);
  assert.match(md, /\*\*Правило: всяко число > 0 → СПРИ\.\*\* Решението „без предизвестие“ отпада/);
});

test("LR3/LR8: §1.1 се парсва от bash и psql получава SQL с идентификатори в кавички (заглушени sudo/docker)", () => {
  const d = tmp("sup-gate-");
  mkdirSync(join(d, "bin"));
  writeFileSync(join(d, "bin", "sudo"), '#!/bin/sh\nexec "$@"\n', { mode: 0o755 });
  writeFileSync(join(d, "bin", "docker"), `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${d}/argv"\n`, { mode: 0o755 });
  const r = spawnSync("bash", ["-c", gateBlock()], { encoding: "utf8", env: { ...process.env, PATH: `${d}/bin:${process.env.PATH}` } });
  assert.equal(r.status, 0, r.stderr);
  const argv = read(join(d, "argv")).split("\n");
  assert.deepEqual(argv.slice(0, 13), ["compose", "-f", "/opt/few-few/current/SupremeDiscordBot/docker-compose.yml", "exec", "-T", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-U", "bot", "-d", "discordbot"]);
  const sql = argv[argv.indexOf("-c") + 1];
  assert.match(sql, /^BEGIN READ ONLY; SELECT .* COMMIT;$/);
  assert.match(sql, /FROM "servers" WHERE "isPremium" OR "planSource" IN \('discord','stripe'\)/);
  assert.match(sql, /FROM "agencies" WHERE "active" OR "accessUntil" > now\(\)/);
  assert.match(sql, /u\."globalRole" = 'USER'/);
  assert.match(sql, /FROM "sessions" s WHERE s\."userId" = u\."id"/);
  assert.match(sql, /e\."sess"->>'userId' = u\."id"/);
  // RT3-3: „някога е влизал“ — освен живите сесии и имейл (пише се само при OAuth вход,
  // routes/auth.js) и API ключ (създава се само от влязъл потребител).
  assert.match(sql, /OR u\."email" IS NOT NULL/);
  assert.match(sql, /OR EXISTS \(SELECT 1 FROM "api_keys" k WHERE k\."userId" = u\."id"\)\)\) AS logged_in_users/);
  assert.match(sql, /"customBotToken" IS NOT NULL AND "botRemovedAt" IS NULL AND "isPremium" = false/);
});

test("RT3-3: logged_in_users — четирите условия са описани под заявката; колоните ги има в схемата", () => {
  const md = RELEASE_MD();
  const sec = md.slice(md.indexOf("**1.1. Гейт без клиенти**"), md.indexOf("**1.2. "));
  const item = sec.slice(sec.indexOf("3. `logged_in_users`"), sec.indexOf("4. `custom_bots_without_plan`"));
  for (const re of [/`sessions`/, /`express_sessions`/, /`email` IS NOT NULL/, /`api_keys`/, /routes\/auth\.js/]) assert.match(item, re, String(re));
  assert.match(item, /някога/, "правилото е „някога е влизал“, не „има жива сесия“");
  const schema = readFileSync(join(SUP, "backend", "prisma", "schema.prisma"), "utf8");
  assert.match(schema, /@@map\("api_keys"\)/);
  assert.match(schema, /^\s+email\s+String\?/m);
});

test("RT3-2: §1.8 Brevo — поддръжката изключва проследяването, тестово писмо, без това пощата не се включва", () => {
  const md = RELEASE_MD();
  const iSec2 = md.indexOf("\n## 2. Деплой\n");
  const i18 = md.indexOf("**1.8. ");
  assert.ok(i18 > md.indexOf("**1.7. ") && i18 < iSec2, "§1.8 е след 1.7 и преди деплоя");
  const s = md.slice(i18, iSec2);
  assert.match(s, /Brevo/);
  assert.match(s, /`BREVO_API_KEY`/);
  assert.match(s, /ПРЕДИ[^\n]*`BREVO_API_KEY`|`BREVO_API_KEY`[^\n]*ПРЕДИ/, "стъпката е преди задаването на ключа");
  assert.match(s, /поддръжката на Brevo/);
  assert.match(s, /при поискване/);
  assert.match(s, /тестово писмо/);
  assert.match(s, /пренаписани/);
  assert.match(s, /статистиката за отваряния и кликове \(ако има такава\) е анонимна/);
  assert.match(s, /Без това e-mail не се включва/);
  assert.doesNotMatch(md, /tracking is off|switched off in the account/i);
});

test("README (Supreme): препратката е към RELEASE-3.18.0.md §1.7 и логът на хоста е задължителен ПРЕДИ деплоя", () => {
  const r = readFileSync(join(root, "deploy", "README.md"), "utf8");
  assert.match(r, /`SupremeDiscordBot\/deploy\/RELEASE-3\.18\.0\.md` §1\.7/);
  assert.doesNotMatch(r, /RELEASE-3\.18\.0\.md` §5/);
  assert.match(r, /RELEASE-3\.18\.0\.md` §1\.7[\s\S]{0,200}задължително ПРЕДИ деплоя/);
});
