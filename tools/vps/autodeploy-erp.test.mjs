// autodeploy-erp.test.mjs — тайните на erp-ascensori и гейтът на изданието.
//
// Три дефекта, намерени при прегледа преди първия тест на машина:
//   1. .env се пренасяше САМО от `current`. Първото разгръщане пада по
//      конструкция (APP_URL е примерният), `current` не се мести — и
//      следващият пуск генерираше НОВИ тайни, падаше пак, в кръг.
//   2. Липсващ .env при СЪЩЕСТВУВАЩ том на базата водеше до нови тайни върху
//      стара база: нова парола = паднал гестионал, нов AUDIT_HMAC_KEY =
//      невалидни подписи в одита.
//   3. HEALTH_TOKEN се четеше с кавичките, които `setup-env.sh` пише — гейтът
//      на изданието не минаваше НИКОГА.
// Тестът е ИЗПЪЛНИМ: реже функциите от истинския скрипт и ги пуска с bash
// върху временна файлова система, с docker/curl/health като заместители.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, statSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf8");

function fn(name) {
  const m = script.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}`, "m"));
  assert.ok(m, `функцията ${name} съществува в autodeploy.sh`);
  return m[0];
}

function layout() {
  const base = mkdtempSync(join(tmpdir(), "autodeploy-erp-"));
  const releases = join(base, "releases");
  mkdirSync(releases);
  return { base, releases, current: join(base, "current"), shared: join(base, "shared") };
}

/** Ново издание с фалшив `setup-env.sh`, който пише .env и излиза с `codice`; `migrazioni` — папките в prisma/migrations. */
function release(L, nome, codice = 0, migrazioni = ["0001_init"]) {
  const d = join(L.releases, nome, "erp-ascensori");
  mkdirSync(join(d, "scripts"), { recursive: true });
  writeFileSync(join(d, "docker-compose.yml"), "services: {}\n");
  for (const m of migrazioni) mkdirSync(join(d, "prisma", "migrations", m), { recursive: true });
  writeFileSync(
    join(d, "scripts", "setup-env.sh"),
    [
      "echo chiamato >> ../../setup-chiamato",
      `[ -f .env ] || printf 'SESSION_SECRET="s"\\nHEALTH_TOKEN="tok123"\\nAPP_URL=https://erp.azienda.it\\n' > .env`,
      // Като `riempi` в истинския скрипт: нов ключ се ДОБАВЯ, зададеният не се пипа.
      `grep -q '^CHIAVE_CIFRATURA=' .env || printf 'CHIAVE_CIFRATURA="nuova"\\n' >> .env`,
      `exit ${codice}`,
    ].join("\n"),
  );
  return join(L.releases, nome);
}

// `sano` — сондата минава ли; `sanoDopo` — пада толкова пъти, после минава; `stati` — поредни
// Health.Status на контейнера app; `rilasci` — поредни отговори на гейта (последният се повтаря).
// `izrichni` — пуск с изричен PROJECTS (ръчен); false = пълният пробег по подразбиране.
function run(L, src, { volume = false, backup = false, sano = true, sanoDopo = 0, rilascio = true, rilasci = null, stati = [], url = "http://127.0.0.1:3050/api/readyz", izrichni = true } = {}) {
  const calls = join(L.base, "docker-calls");
  const seq = (name, arr) => { writeFileSync(join(L.base, name), arr.join("\n") + (arr.length ? "\n" : "")); };
  seq("stati", stati);
  seq("rilasci", (rilasci ?? [rilascio]).map(String));
  writeFileSync(join(L.base, "health-n"), "0\n");
  const cfg = [
    "set -euo pipefail",
    `SRC="${src}"`,
    `RELEASES_DIR="${L.releases}"`,
    `CURRENT_LINK="${L.current}"`,
    `SHARED_DIR="${L.shared}"`,
    `ERP_HEALTH_URL="${url}"`,
    `PROJECTS_IZRICHNI="${izrichni ? 1 : ""}"`,
    `SKIPPED_FILE="${L.base}/skipped"`,
    "deploy_failed=0",
    "log() { :; }; ok() { :; }; warn() { echo \"WARN $*\"; }",
    "sleep() { :; }",
    // поредна стойност от файл: първият ред се маха, последният остава
    `next_of() { local f="${L.base}/$1" v; v="$(head -n 1 "$f")"; if [ "$(wc -l < "$f")" -gt 1 ]; then sed -i 1d "$f"; fi; printf '%s' "$v"; }`,
    `health() { echo "health $*" >> "${calls}"; local n; n=$(( $(cat "${L.base}/health-n") + 1 )); echo "$n" > "${L.base}/health-n";` +
      ` if [ ${sano ? 1 : 0} = 1 ] && [ "$n" -gt ${sanoDopo} ]; then return 0; fi; return 1; }`,
    // docker: том и работещ backup по избор; всяко извикване се записва с папката (кое издание).
    `docker() { echo "$PWD :: $*" >> "${calls}"; if [ "$1 $2" = "volume inspect" ]; then return ${volume ? 0 : 1}; fi;` +
      ` if [ "$*" = "compose ps --status running --services" ]; then ${backup ? "echo backup" : ":"}; fi;` +
      ` if [ "$*" = "compose ps -q app" ]; then echo cid-app; fi;` +
      ` if [ "$1" = inspect ]; then next_of stati; echo; fi; return 0; }`,
    // curl: записва конфигурацията от stdin — там стои токенът.
    `curl() { cat > "${L.base}/curl-config"; printf '{"pronto":true,"rilascio":%s}\\n' "$(next_of rilasci)"; }`,
    fn("skip_project"),
    fn("carry_env"),
    fn("erp_rollback"),
    fn("erp_wait_settled"),
    fn("deploy_erp_ascensori"),
    "deploy_erp_ascensori",
    'echo "FAILED=$deploy_failed"',
  ].join("\n");
  return execFileSync("bash", ["-c", cfg], { encoding: "utf8" });
}

const mode = (p) => (statSync(p).mode & 0o777).toString(8);
const chiamate = (L) =>
  existsSync(join(L.releases, "setup-chiamato"))
    ? readFileSync(join(L.releases, "setup-chiamato"), "utf8").trim().split("\n").length
    : 0;

test("пръв деплой пада на APP_URL, но .env остава на СТАБИЛНИЯ път; вторият не генерира нови тайни", () => {
  const L = layout();
  try {
    const r1 = release(L, "r1", 1);
    const out1 = run(L, r1);
    assert.match(out1, /FAILED=1/);
    const shared = join(L.shared, "erp-ascensori", ".env");
    assert.ok(existsSync(shared), "генерираният .env е записан в споделения път");
    assert.equal(mode(shared), "600");
    assert.match(out1, new RegExp(`APP_URL в ${shared.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}`));

    // Човекът редактира СПОДЕЛЕНИЯ файл; `current` още не съществува.
    writeFileSync(shared, 'SESSION_SECRET="s"\nHEALTH_TOKEN="tok123"\nAPP_URL=https://erp.cliente.it\n');
    const r2 = release(L, "r2", 0);
    const out2 = run(L, r2);
    assert.match(out2, /FAILED=0/);
    // Вторият пуск вика setup-env.sh пак — само за НОВИ ключове; зададеното остава.
    assert.equal(chiamate(L), 2, "setup-env.sh допълва и обновената инсталация");
    const env2 = readFileSync(join(r2, "erp-ascensori", ".env"), "utf8");
    assert.match(env2, /erp\.cliente\.it/);
    assert.match(env2, /^SESSION_SECRET="s"$/m, "зададената тайна не се сменя");
  } finally {
    rmSync(L.base, { recursive: true, force: true });
  }
});

test("пълен пробег на сървър без ERP: пропуск, без провал, без тайни, без запис на ref", () => withL((L) => {
  const r = release(L, "r1", 1);
  const out = run(L, r, { izrichni: false });
  assert.match(out, /FAILED=0/, "пропускът не спира `current` за останалите");
  assert.match(out, /erp-ascensori НЕ е обновен: не е инсталиран/);
  assert.equal(chiamate(L), 0, "setup-env.sh не се вика");
  assert.ok(!existsSync(join(L.shared, "erp-ascensori", ".env")), "без нови тайни");
  assert.equal(readFileSync(join(L.base, "skipped"), "utf8").trim(), "erp-ascensori");
}));

test("пълен пробег с инсталирано ERP (.env на стабилния път): обновява нормално", () => withL((L) => {
  mkdirSync(join(L.shared, "erp-ascensori"), { recursive: true });
  writeFileSync(join(L.shared, "erp-ascensori", ".env"), 'SESSION_SECRET="s"\nHEALTH_TOKEN="tok123"\nAPP_URL=https://erp.cliente.it\n');
  const r = release(L, "r1", 0);
  const out = run(L, r, { izrichni: false });
  assert.match(out, /FAILED=0/);
  assert.doesNotMatch(out, /НЕ е обновен/);
  assert.match(readFileSync(join(r, "erp-ascensori", ".env"), "utf8"), /erp\.cliente\.it/);
  assert.ok(!existsSync(join(L.base, "skipped")));
}));

test("обновяване: новият ключ (CHIAVE_CIFRATURA) стига до инсталацията и до споделения .env, старите не се пипат", () => withL((L) => {
  // 2.12.2026: ERP-то на сървъра остана без CHIAVE_CIFRATURA — setup-env.sh се викаше само при
  // първа инсталация, а DEPLOY.md обещаваше, че старата инсталация получава ключа при следващия пуск.
  const shared = join(L.shared, "erp-ascensori", ".env");
  mkdirSync(dirname(shared), { recursive: true });
  writeFileSync(shared, 'SESSION_SECRET="s"\nHEALTH_TOKEN="tok123"\nAPP_URL=https://erp.cliente.it\n', { mode: 0o600 });
  const r = release(L, "r1", 0);
  const out = run(L, r, { volume: true, backup: true });
  assert.match(out, /FAILED=0/);
  assert.equal(chiamate(L), 1, "setup-env.sh допълва обновената инсталация");
  for (const f of [join(r, "erp-ascensori", ".env"), shared]) {
    const e = readFileSync(f, "utf8");
    assert.match(e, /^CHIAVE_CIFRATURA="nuova"$/m, `новият ключ е в ${f}`);
    assert.match(e, /^SESSION_SECRET="s"$/m);
    assert.match(e, /erp\.cliente\.it/);
  }
  assert.equal(mode(shared), "600");
}));

test("обновяване: setup-env.sh пада → предупреждение, ERP се обновява, споделеният .env не се пипа", () => withL((L) => {
  const shared = join(L.shared, "erp-ascensori", ".env");
  mkdirSync(dirname(shared), { recursive: true });
  const prima = 'SESSION_SECRET="s"\nHEALTH_TOKEN="tok123"\nAPP_URL=https://erp.cliente.it\n';
  writeFileSync(shared, prima, { mode: 0o600 });
  const r = release(L, "r1", 1);
  const out = run(L, r, { volume: true, backup: true });
  assert.match(out, /FAILED=0/, "липсващ незадължителен ключ не спира работеща инсталация");
  assert.match(out, /WARN erp-ascensori: scripts\/setup-env\.sh не мина/);
  assert.equal(readFileSync(shared, "utf8"), prima);
  // Прегледът на #582: скриптът дописва ключа ПРЕДИ проверките, които падат. Изданието не бива да
  // тръгне с ключ, който споделеният .env няма — следващият пуск би родил друг и шифрованото с
  // първия става нечетимо.
  assert.equal(readFileSync(join(r, "erp-ascensori", ".env"), "utf8"), prima, "изданието се връща към споделения .env");
}));

test("обновяване: примерната POSTGRES_PASSWORD (CAMBIAMI) — setup-env.sh не се пуска, паролата не се сменя само във файла", () => withL((L) => {
  const shared = join(L.shared, "erp-ascensori", ".env");
  mkdirSync(dirname(shared), { recursive: true });
  const prima = 'SESSION_SECRET="s"\nHEALTH_TOKEN="tok123"\nAPP_URL=https://erp.cliente.it\nPOSTGRES_PASSWORD="CAMBIAMI"\n';
  writeFileSync(shared, prima, { mode: 0o600 });
  const r = release(L, "r1", 0);
  const out = run(L, r, { volume: true, backup: true });
  assert.match(out, /FAILED=0/);
  assert.match(out, /WARN erp-ascensori: POSTGRES_PASSWORD е още примерната/);
  assert.equal(chiamate(L), 0, "setup-env.sh не се вика");
  assert.equal(readFileSync(shared, "utf8"), prima);
  assert.equal(readFileSync(join(r, "erp-ascensori", ".env"), "utf8"), prima);
}));

test("пълен пробег: том без .env е счупена инсталация — пада гласно, не се пропуска", () => withL((L) => {
  const r = release(L, "r1", 0);
  const out = run(L, r, { izrichni: false, volume: true });
  assert.match(out, /FAILED=1/);
  assert.match(out, /НЕ генерирам нови тайни/);
}));

test("том на базата без .env → отказ, БЕЗ нови тайни", () => {
  const L = layout();
  try {
    const r = release(L, "r1", 0);
    const out = run(L, r, { volume: true });
    assert.match(out, /FAILED=1/);
    assert.match(out, /НЕ генерирам нови тайни/);
    assert.equal(chiamate(L), 0);
    assert.ok(!existsSync(join(r, "erp-ascensori", ".env")));
    assert.ok(!existsSync(join(L.shared, "erp-ascensori", ".env")));
  } finally {
    rmSync(L.base, { recursive: true, force: true });
  }
});

test("HEALTH_TOKEN в кавички стига до гейта БЕЗ кавичките", () => {
  const L = layout();
  try {
    mkdirSync(join(L.shared, "erp-ascensori"), { recursive: true });
    writeFileSync(join(L.shared, "erp-ascensori", ".env"), 'HEALTH_TOKEN="tok123"\nAPP_URL=https://erp.cliente.it\n');
    const r = release(L, "r1", 0);
    const out = run(L, r);
    assert.match(out, /FAILED=0/);
    const conf = readFileSync(join(L.base, "curl-config"), "utf8");
    assert.equal(conf.trim(), 'header = "x-health-token: tok123"');
  } finally {
    rmSync(L.base, { recursive: true, force: true });
  }
});

// ── Прегледът на #558 (Кодаджията, VPS-аджията): fail-closed гейт, задължителен дъмп, откат ─────────
const calls = (L) => (existsSync(join(L.base, "docker-calls")) ? readFileSync(join(L.base, "docker-calls"), "utf8") : "");
const env = (L, extra = "") => {
  mkdirSync(join(L.shared, "erp-ascensori"), { recursive: true });
  writeFileSync(join(L.shared, "erp-ascensori", ".env"), `HEALTH_TOKEN="tok123"\nAPP_URL=https://erp.cliente.it\n${extra}`);
};
const lastGood = (L) => join(L.shared, "erp-ascensori", "last-good");
const withL = (body) => { const L = layout(); try { body(L); } finally { rmSync(L.base, { recursive: true, force: true }); } };

test("успешно издание става last-good (целта на отката; prune_releases я пази)", () => withL((L) => {
  env(L);
  const r = release(L, "r1");
  assert.match(run(L, r), /FAILED=0/);
  assert.equal(readFileSync(lastGood(L), "utf8").trim(), join(r, "erp-ascensori"));
}));

test("без HEALTH_TOKEN гейтът на изданието НЕ се пропуска тихо — провал (fail-closed)", () => withL((L) => {
  mkdirSync(join(L.shared, "erp-ascensori"), { recursive: true });
  writeFileSync(join(L.shared, "erp-ascensori", ".env"), "APP_URL=https://erp.cliente.it\n");
  const out = run(L, release(L, "r1"));
  assert.match(out, /FAILED=1/);
  assert.match(out, /HEALTH_TOKEN/);
  assert.ok(!existsSync(lastGood(L)));
}));

test("съществуваща база без работещ backup: без миграции (без up), провал", () => withL((L) => {
  env(L);
  const out = run(L, release(L, "r1"), { volume: true, backup: false });
  assert.match(out, /FAILED=1/);
  assert.match(out, /дъмп/);
  assert.doesNotMatch(calls(L), /compose up -d --build/);
}));

test("rilascio пада, няма нови миграции: откат към last-good", () => withL((L) => {
  env(L);
  const r1 = release(L, "r1");
  assert.match(run(L, r1), /FAILED=0/);
  const r2 = release(L, "r2");
  const out = run(L, r2, { rilascio: false });
  assert.match(out, /FAILED=1/);
  const c = calls(L).split("\n").filter((l) => l.includes("compose up -d --build"));
  assert.ok(c.at(-1).startsWith(join(r1, "erp-ascensori")), `последният up е на r1:\n${c.join("\n")}`);
  assert.equal(readFileSync(lastGood(L), "utf8").trim(), join(r1, "erp-ascensori"), "last-good не се мести");
}));

test("health пада и новото издание е приложило миграции: app/automatismi спират, без стар код, вика човек", () => withL((L) => {
  env(L);
  const r1 = release(L, "r1", 0, ["0001_init"]);
  assert.match(run(L, r1), /FAILED=0/);
  const r2 = release(L, "r2", 0, ["0001_init", "0002_nuova"]);
  const out = run(L, r2, { sano: false });
  assert.match(out, /FAILED=1/);
  assert.match(out, /0002_nuova/);
  assert.match(out, /нужен е човек/i);
  const c = calls(L);
  assert.match(c, new RegExp(`${join(r2, "erp-ascensori").replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")} :: compose stop app automatismi`));
  assert.equal(c.split("\n").filter((l) => l.startsWith(join(r1, "erp-ascensori")) && l.includes("compose up")).length, 1, "r1 не се вдига втори път");
}));

test("сондата: портът от APP_PORT в .env и маркер \"pronto\":true", () => withL((L) => {
  env(L, "APP_PORT=3055\n");
  assert.match(run(L, release(L, "r1"), { url: "" }), /FAILED=0/);
  assert.match(calls(L), /health http:\/\/127\.0\.0\.1:3055\/api\/readyz erp-ascensori "pronto":true/);
}));

// ── Третият преглед на #558 (VPS-аджията) ─────────────────────────────────────────────────────────
test("бавен старт (миграции в entrypoint): сондата пада, контейнерът е starting → изчакване, после жив — без откат и без stop", () => withL((L) => {
  env(L);
  const r1 = release(L, "r1", 0, ["0001_init"]);
  assert.match(run(L, r1), /FAILED=0/);
  const r2 = release(L, "r2", 0, ["0001_init", "0002_nuova"]);
  const out = run(L, r2, { sanoDopo: 1, stati: ["starting", "starting", "healthy"] });
  assert.match(out, /FAILED=0/, out);
  assert.doesNotMatch(calls(L), /compose stop app automatismi/);
  assert.equal(readFileSync(lastGood(L), "utf8").trim(), join(r2, "erp-ascensori"));
}));

test("откатът вдига стария код с ТЕКУЩАТА конфигурация от $SHARED_DIR, не с копието отпреди", () => withL((L) => {
  env(L);
  const r1 = release(L, "r1");
  assert.match(run(L, r1), /FAILED=0/);
  env(L, "BACKUP_AGE_RECIPIENT=age1nuovo\n");
  const out = run(L, release(L, "r2"), { rilascio: false });
  assert.match(out, /FAILED=1/);
  assert.match(readFileSync(join(r1, "erp-ascensori", ".env"), "utf8"), /age1nuovo/);
}));

test("гейтът на изданието: временен отказ се опитва пак (до 3 пъти), не води до откат", () => withL((L) => {
  env(L);
  const out = run(L, release(L, "r1"), { rilasci: ["false", "true"] });
  assert.match(out, /FAILED=0/, out);
}));
