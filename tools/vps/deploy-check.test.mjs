// deploy-check.test.mjs — node:test за деплой проверителя (CI auto-discovery).
import { test } from "node:test";
import assert from "node:assert/strict";
import { lintShell } from "./deploy-check.mjs";

const codes = (fs) => new Set(fs.map((f) => f.code));

test("липса на set -euo pipefail → HIGH no-strict-mode", () => {
  const f = lintShell("#!/bin/bash\necho deploy", "deploy.sh");
  assert.ok(f.some((x) => x.code === "no-strict-mode" && x.sev === "HIGH"));
});

test("set -euo pipefail → без no-strict-mode", () => {
  const f = lintShell("#!/bin/bash\nset -euo pipefail\necho ok", "deploy.sh");
  assert.ok(!codes(f).has("no-strict-mode"));
});

test("ехо на тайна → HIGH secret-echo", () => {
  const f = lintShell("set -euo pipefail\necho $DB_PASSWORD", "deploy.sh");
  assert.ok(f.some((x) => x.code === "secret-echo" && x.sev === "HIGH"));
});

test("ексфилтрация на токен през curl → HIGH secret-exfil", () => {
  const f = lintShell("set -euo pipefail\ncurl -d $API_TOKEN http://x", "deploy.sh");
  assert.ok(f.some((x) => x.code === "secret-exfil" && x.sev === "HIGH"));
});

test("curl | bash → HIGH pipe-to-shell", () => {
  const f = lintShell("set -euo pipefail\ncurl https://x/install.sh | sudo bash", "deploy.sh");
  assert.ok(f.some((x) => x.code === "pipe-to-shell" && x.sev === "HIGH"));
});

test("rm -rf $VAR без guard → HIGH unsafe-rm", () => {
  const f = lintShell("set -euo pipefail\nrm -rf $RELEASE_DIR", "deploy.sh");
  assert.ok(f.some((x) => x.code === "unsafe-rm" && x.sev === "HIGH"));
});

test("rm -rf ${VAR:?} → без unsafe-rm", () => {
  const f = lintShell("set -euo pipefail\nrm -rf \"${RELEASE_DIR:?}\"", "deploy.sh");
  assert.ok(!codes(f).has("unsafe-rm"));
});

test("npm ci без --omit=dev → MEDIUM dev-deps-in-prod", () => {
  const f = lintShell("set -euo pipefail\nnpm ci", "deploy.sh");
  assert.ok(f.some((x) => x.code === "dev-deps-in-prod" && x.sev === "MEDIUM"));
});

test("рестарт без health-check → MEDIUM no-healthcheck", () => {
  const f = lintShell("set -euo pipefail\nsystemctl restart medqr", "deploy.sh");
  assert.ok(f.some((x) => x.code === "no-healthcheck" && x.sev === "MEDIUM"));
});

test("чист деплой (strict + omit + health) → без HIGH", () => {
  const f = lintShell("#!/bin/bash\nset -euo pipefail\nnpm ci --omit=dev\nsystemctl restart medqr\ncurl -f http://localhost/health || rollback", "deploy.sh");
  assert.ok(!f.some((x) => x.sev === "HIGH"));
});

// ─── secret-echo: ЛОГ ≠ ЗАПИС (07.08.2026) ──────────────────────────────────
// Проверката гони тайна, попаднала в CI/journalctl. Но тайна, ЗАПИСАНА във файл,
// е точно как една тайна легитимно се ражда на сървъра (autodeploy генерира
// REDIS_PASSWORD в .env, mode 600) — тя никога не минава през stdout. Първата
// версия не различаваше двете и обяви собствения ни запис за изтичане.
// Разхлабване на детектор иска доказателство, че още хваща истинското — оттук
// нататък четирите изтичания и двата записа са закотвени.

test("запис на тайна във ФАЙЛ не е изтичане", () => {
  const f = lintShell('set -euo pipefail\nprintf "PASSWORD=%s\\n" "$secret_value" >> "$env_file"', "deploy.sh");
  assert.ok(!codes(f).has("secret-echo"));
});

test("запис в път с променлива също не е изтичане", () => {
  const f = lintShell('set -euo pipefail\nprintf "TOKEN=%s\\n" "$tok" >> "$d/.env"', "deploy.sh");
  assert.ok(!codes(f).has("secret-echo"));
});

test("гол echo на тайна ОЩЕ е изтичане", () => {
  const f = lintShell('set -euo pipefail\necho "PASSWORD=$secret_value"', "deploy.sh");
  assert.ok(codes(f).has("secret-echo"));
});

test("пренасочване към /dev/stdout е ЛОГ, не запис", () => {
  const f = lintShell('set -euo pipefail\nprintf "SECRET=%s\\n" "$secret_value" > /dev/stdout', "deploy.sh");
  assert.ok(codes(f).has("secret-echo"));
});

test("пренасочване към stderr (>&2) е ЛОГ, не запис", () => {
  const f = lintShell('set -euo pipefail\nprintf "API_KEY=%s\\n" "$k" >&2', "deploy.sh");
  assert.ok(codes(f).has("secret-echo"));
});

test("cat на частен ключ ОЩЕ е изтичане", () => {
  const f = lintShell("set -euo pipefail\ncat /root/.private_key", "deploy.sh");
  assert.ok(codes(f).has("secret-echo"));
});

// ─── secret-echo: СТОЙНОСТ, не ДУМА (24.09.2026) ────────────────────────────
// Шумът от думи („check BOT_TOKEN“) крие истинското. Закотвяме и двете посоки.

test("реалното изтичане от stripe-setup.sh (${WH_SECRET} в echo) е хванато", () => {
  const f = lintShell('set -euo pipefail\necho "  ЗАПИШИ: STRIPE_WEBHOOK_SECRET=${WH_SECRET}"', "stripe-setup.sh");
  assert.ok(codes(f).has("secret-echo"));
});

test("разгъване на тайна променлива без „ИМЕ=“ е изтичане", () => {
  const f = lintShell('set -euo pipefail\necho "value: $API_TOKEN"', "deploy.sh");
  assert.ok(codes(f).has("secret-echo"));
});

test("имена на тайни в инструкция НЕ са изтичане", () => {
  const f = lintShell('set -euo pipefail\necho "Fill in ENCRYPTION_KEY, SESSION_SECRET, API_SECRET"\necho -e "${YELLOW}check BOT_TOKEN${NC}"\necho "  STRIPE_SECRET_KEY=<ключът>"', "deploy.sh");
  assert.ok(!codes(f).has("secret-echo"));
});

test("думата „token“ в текст с НЕтайна променлива НЕ е изтичане", () => {
  const f = lintShell('set -euo pipefail\necho "rejects invalid bearer token [$local_code]"', "smoke.sh");
  assert.ok(!codes(f).has("secret-echo"));
});

test("печат само на ДЪЛЖИНАТА (${#VAR}) не е изтичане — стойността не излиза", () => {
  const f = lintShell('set -euo pipefail\necho "secret (${#WH_SECRET} chars)"', "x.sh");
  assert.ok(!codes(f).has("secret-echo"));
});

test("брояч $pass в smoke тест НЕ е парола", () => {
  const f = lintShell('set -euo pipefail\nok() { printf "  ✓ %s\\n" "$1"; pass=$((pass+1)); }\nprintf "passed: %s\\n" "$pass"', "smoke.sh");
  assert.ok(!codes(f).has("secret-echo"));
});

test("присвояване WH_SECRET=$(echo … | grep …) НЕ е печат; печатът му след това — е", () => {
  const assign = lintShell(`set -euo pipefail\nWH_SECRET=$(echo "$WH_JSON" | grep -o whsec_x)`, "x.sh");
  assert.ok(!codes(assign).has("secret-echo"));
  const printed = lintShell(`set -euo pipefail\nWH_SECRET=$(echo "$WH_JSON" | grep -o whsec_x)\necho "$WH_SECRET"`, "x.sh");
  assert.ok(codes(printed).has("secret-echo"));
});

test("$DB_PASSWD и $ADMIN_PASSWORD в echo са изтичане", () => {
  assert.ok(codes(lintShell('set -euo pipefail\necho "$DB_PASSWD"', "x.sh")).has("secret-echo"));
  assert.ok(codes(lintShell('set -euo pipefail\necho "pw: $ADMIN_PASSWORD"', "x.sh")).has("secret-echo"));
});

// ─── Незащитен subshell под `set -e` ────────────────────────────────────────
// Реален дефект (07.08.2026): `( cd "$d"; bash deploy.sh )` без `||` в
// autodeploy.sh. При `set -e` провалът на ЕДИН продукт прекратява целия пробег —
// следващите остават неразгърнати, symlink-ът и резюмето се прескачат, а базата
// вече е мигрирана. Три блока наведнъж.

test("subshell с bash deploy.sh без гард е нарушение", () => {
  const f = lintShell('set -euo pipefail\n( cd "$d"\n  bash deploy.sh\n)\n', "autodeploy.sh");
  assert.ok(codes(f).has("unguarded-subshell"));
});

test("същият subshell с `|| { … }` е чист", () => {
  const f = lintShell('set -euo pipefail\n( cd "$d"\n  bash deploy.sh\n) || { warn "паднa"; deploy_failed=1; return; }\n', "autodeploy.sh");
  assert.ok(!codes(f).has("unguarded-subshell"));
});

test("едноредов вариант също се лови", () => {
  const f = lintShell('set -euo pipefail\n( cd "$d" && bash deploy.sh )\n', "autodeploy.sh");
  assert.ok(codes(f).has("unguarded-subshell"));
});

test("тривиален subshell (без деплой команда) не е нарушение", () => {
  const f = lintShell('set -euo pipefail\n( cd "$d" && pwd )\n', "autodeploy.sh");
  assert.ok(!codes(f).has("unguarded-subshell"));
});

test("без `set -e` правилото не важи — там subshell не убива пробега", () => {
  const f = lintShell('#!/bin/bash\n( cd "$d" && bash deploy.sh )\n', "x.sh");
  assert.ok(!codes(f).has("unguarded-subshell"));
});

// ─── Покритие на ЦЕЛИЯ файл (одит 25.09.2026, H2) ───────────────────────────
// Мързеливият регекс тръгваше от ЕДНОРЕДОВ `( cd … ) \` и се разтягаше до първия
// ред, започващ с `)`, стотици редове по-надолу → всичко между тях беше невидимо.
// Така неохраненият билд на mastilko в autodeploy.sh мина незабелязан.
test("нарушение в средата на дълъг файл се хваща (между охранени subshell-и)", () => {
  const filler = (n, tag) => Array.from({ length: n }, (_, i) => `  echo "${tag} ${i}"`).join("\n");
  const src = [
    "#!/usr/bin/env bash", "set -euo pipefail",
    'a() {\n  ( cd "$x" && npm ci --omit=dev ) \\\n    || { warn "a"; deploy_failed=1; return; }',
    filler(300, "a"), "}",
    // нарушителят — многоредов, без гард, в средата
    'm() {\n  ( cd "$M" \\\n    && npm ci \\\n    && npm run build )',
    filler(300, "m"), "}",
    // охранен многоредов блок по-надолу: затварящото му `)` в начало на ред беше
    // котвата, до която старият регекс „прескачаше“
    'z() {\n  ( cd "$d"\n    bash deploy.sh\n  ) || { warn "z"; deploy_failed=1; return; }\n}',
  ].join("\n");
  const f = lintShell(src, "long.sh").find((x) => x.code === "unguarded-subshell");
  assert.ok(f, "нарушението в средата е хванато");
  assert.match(f.msg, /\(1 бр\.\)/);
  const line = src.split("\n").findIndex((l) => l.includes('( cd "$M"')) + 1;
  assert.match(f.msg, new RegExp(`${line}: \\( cd "\\$M"`), "съобщението сочи точния ред");
});

test("subshellEnd: кавички, $( … ) и коментари не объркват края", async () => {
  const { subshellEnd } = await import("./deploy-check.mjs");
  const s = '( cd "$(dirname "$P")" # коментар с )\n  echo \'буквално )\' "текст ( без край"\n) || x';
  assert.equal(subshellEnd(s, 0), s.lastIndexOf(")"));
});

test("всеки `( cd` в реалния autodeploy.sh има намерен край (нищо не е прескочено)", async () => {
  const { readFileSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { subshellEnd } = await import("./deploy-check.mjs");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const src = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf-8");
  const re = /^[ \t]*\(\s*cd\s/gm;
  let m, n = 0;
  while ((m = re.exec(src)) !== null) {
    const open = src.indexOf("(", m.index);
    const close = subshellEnd(src, open);
    assert.ok(close > open, `край за ред ${src.slice(0, m.index).split("\n").length}`);
    // Нито един subshell в деплой скрипта не е по-дълъг от 40 реда — по-дълъг значи прескок.
    assert.ok(src.slice(open, close).split("\n").length <= 40, "разумна дължина");
    n++;
  }
  assert.ok(n >= 15, `обходени са всички (${n})`);
});

test("реалният autodeploy.sh минава правилото", async () => {
  const { readFileSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const src = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf-8");
  assert.ok(!codes(lintShell(src, "deploy/autodeploy.sh")).has("unguarded-subshell"));
});

test("чистене с `ls` без `|| true` при pipefail се хваща", () => {
  // Най-тихият провал в скрипта: празен шаблон → `ls` връща 2 → pipefail вдига
  // конвейера → set -e прекратява БЕЗ нито един ред изход. Деплоят изглежда
  // успешен, но `current` symlink-ът и чистенето на релийзи не се случват.
  const src = 'set -euo pipefail\nls -1dt "$D".bak-* 2>/dev/null | tail -n +3 | xargs -r rm -rf\n';
  assert.ok(codes(lintShell(src, "x.sh")).has("cleanup-kills-script"));
});

test("същият ред с `|| true` е наред", () => {
  const src = 'set -euo pipefail\nls -1dt "$D".bak-* 2>/dev/null | tail -n +3 | xargs -r rm -rf || true\n';
  assert.ok(!codes(lintShell(src, "x.sh")).has("cleanup-kills-script"));
});

test("присвояване и заместване на процес НЕ са нарушение", () => {
  // `x="$(ls …)"` взима кода на присвояването, а `done < <(ls …)` не го
  // разпространява — правило, което ги маркира, би шумяло без причина.
  const a = 'set -euo pipefail\nprev="$(ls -1dt "$R"/*/ 2>/dev/null | sed -n 2p)"\n';
  const b = 'set -euo pipefail\nwhile read -r x; do :; done < <(ls -1dt "$R"/*/ 2>/dev/null | tail -n +3)\n';
  assert.ok(!codes(lintShell(a, "x.sh")).has("cleanup-kills-script"));
  assert.ok(!codes(lintShell(b, "x.sh")).has("cleanup-kills-script"));
});

test("без pipefail правилото не важи", () => {
  const src = '#!/bin/bash\nls -1dt "$D".bak-* | xargs -r rm -rf\n';
  assert.ok(!codes(lintShell(src, "x.sh")).has("cleanup-kills-script"));
});

test("реалният autodeploy.sh минава и това правило", async () => {
  const { readFileSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const src = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf-8");
  assert.ok(!codes(lintShell(src, "deploy/autodeploy.sh")).has("cleanup-kills-script"));
});

// ── assign-kills-script ──────────────────────────────────────────────────────
// Реален инцидент: липсващ /etc/vizitka/vizitka.env спираше ЦЕЛИЯ autodeploy в
// блока КОНФИГУРАЦИЯ, без нито един ред изход, дори при PROJECTS="adblock".
test("присвояване от конвейер със заглушен stderr без || true → HIGH assign-kills-script", () => {
  const src = 'set -euo pipefail\nX="${X:-$(sed -n \'s/^PORT=//p\' /etc/x.env 2>/dev/null | head -1)}"\n';
  assert.ok(lintShell(src, "deploy.sh").some((f) => f.code === "assign-kills-script" && f.sev === "HIGH"));
});

test("същото присвояване с || true → чисто", () => {
  const src = 'set -euo pipefail\nX="${X:-$(sed -n \'s/^PORT=//p\' /etc/x.env 2>/dev/null | head -1 || true)}"\n';
  assert.ok(!codes(lintShell(src, "deploy.sh")).has("assign-kills-script"));
});

test("local присвояване от конвейер → hit; без конвейер и без 2>/dev/null → не", () => {
  const bad = 'set -euo pipefail\n  local p; p="$(grep -E \'^PORT=\' "$d/.env" 2>/dev/null | head -1)"\n';
  const fine = 'set -euo pipefail\nver="$(node -p "require(\'./package.json\').version")"\n';
  assert.ok(codes(lintShell(bad, "x.sh")).has("assign-kills-script"));
  assert.ok(!codes(lintShell(fine, "x.sh")).has("assign-kills-script"));
});

test("без pipefail правилото не важи", () => {
  const src = 'set -e\nX="$(sed -n p /etc/x.env 2>/dev/null | head -1)"\n';
  assert.ok(!codes(lintShell(src, "x.sh")).has("assign-kills-script"));
});

test("реалният autodeploy.sh минава и това правило", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const { dirname, join } = await import("node:path");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const src = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf8");
  assert.ok(!codes(lintShell(src, "deploy/autodeploy.sh")).has("assign-kills-script"));
});

test("блокът КОНФИГУРАЦИЯ оцелява без /etc/vizitka/vizitka.env (изпълнява се наистина)", async () => {
  const { readFileSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const { dirname, join } = await import("node:path");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const src = readFileSync(join(root, "deploy", "autodeploy.sh"), "utf8").split("\n");
  const end = src.findIndex((l) => l.startsWith("# ╚"));
  assert.ok(end > 20, "намерен край на блока КОНФИГУРАЦИЯ");
  const cfg = src.slice(0, end).join("\n") + '\necho __CONFIG_OK__\n';
  const out = execFileSync("bash", ["-c", cfg], { encoding: "utf8" });
  assert.match(out, /__CONFIG_OK__/);
});

// ─── secret-echo: група `{ … } > file` (фалшива аларма в vizitka/server-setup.sh) ─
test("echo на тайна в `{ … } > file` е ЗАПИС, не лог", () => {
  const f = lintShell('set -euo pipefail\n{\n  echo "PRINT_API_SECRET=$s"\n  echo "SMTP_PASS=$p"\n} > "$ENV_FILE"', "setup.sh");
  assert.ok(!codes(f).has("secret-echo"));
});
test("същото в `( … ) >> file` subshell", () => {
  const f = lintShell('set -euo pipefail\n(\n  echo "TOKEN=$t"\n) >> "$d/.env"', "setup.sh");
  assert.ok(!codes(f).has("secret-echo"));
});
test("група, пренасочена към stderr, ОЩЕ е лог", () => {
  const f = lintShell('set -euo pipefail\n{\n  echo "SECRET=$s"\n} >&2', "setup.sh");
  assert.ok(codes(f).has("secret-echo"));
});
test("група БЕЗ пренасочване ОЩЕ е лог", () => {
  const f = lintShell('set -euo pipefail\n{\n  echo "SECRET=$s"\n}', "setup.sh");
  assert.ok(codes(f).has("secret-echo"));
});
test(">&2 вътре във файлова група ОЩЕ е лог", () => {
  const f = lintShell('set -euo pipefail\n{\n  echo "SECRET=$s" >&2\n} > "$f"', "setup.sh");
  assert.ok(codes(f).has("secret-echo"));
});
test("функция `f() {` с тайна след нея не се освобождава", () => {
  const f = lintShell('set -euo pipefail\nf() {\n  echo "SECRET=$s"\n} > "$log"', "setup.sh");
  assert.ok(codes(f).has("secret-echo"));
});

// ── undefined-function: извикана помощна функция без дефиниция ───────────────
// Регресия от червения екип (08.09.2026): `fivem_indexnow` беше изпусната при
// сливане, `bash -n` минаваше, а деплоят умираше след зелената здравна проба.
test("извикана функция без дефиниция → HIGH undefined-function", () => {
  const src = `#!/usr/bin/env bash\nset -euo pipefail\ndeploy_x() {\n  health "$U" x\n  x_indexnow\n}\ndeploy_x\n`;
  const f = lintShell(src, "s.sh").find((x) => x.code === "undefined-function");
  assert.ok(f, "очаквах undefined-function");
  assert.equal(f.sev, "HIGH");
  assert.match(f.msg, /x_indexnow/);
  assert.doesNotMatch(f.msg, /deploy_x/, "дефинираната не бива да се брои");
});

test("същата функция, дефинирана по-долу → без undefined-function", () => {
  const src = `#!/usr/bin/env bash\nset -euo pipefail\ndeploy_x() {\n  x_indexnow\n}\nx_indexnow() {\n  echo ping\n}\ndeploy_x\n`;
  assert.equal(lintShell(src, "s.sh").some((x) => x.code === "undefined-function"), false);
});

test("присвояване и външни команди без долна черта не се броят", () => {
  const src = `#!/usr/bin/env bash\nset -euo pipefail\nmy_var=1\ndeploy_failed=1\nnpm ci --omit=dev\ndocker compose up -d\n`;
  assert.equal(lintShell(src, "s.sh").some((x) => x.code === "undefined-function"), false);
});

// Фалшиви тревоги, видени при „всичко в main“ (25.11.2026): `pg_restore` е външна команда на
// PostgreSQL (offsite-backup.sh), а `списък+=(…)` е добавяне към масив — нито едното не е функция.
// Истински липсваща помощна функция до тях пак се лови.
test("външни команди с долна черта (pg_restore …) и добавяне към масив (x+=) не се броят", () => {
  const src = `#!/usr/bin/env bash\nset -euo pipefail\npg_restore -l f.dump\npg_dump -Fc db > x\npg_isready -q\nlg_any+=("a")\nx_indexnow\n`;
  const f = lintShell(src, "s.sh").find((x) => x.code === "undefined-function");
  assert.ok(f, "x_indexnow пак е липсваща функция");
  assert.doesNotMatch(f.msg, /pg_restore|pg_dump|pg_isready|lg_any/);
  assert.match(f.msg, /x_indexnow/);
});

test("тялото на heredoc е данни: nginx `server_name` не е извикване на функция", () => {
  const src = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    "cat > /etc/nginx/sites-available/x.conf <<NG",
    "server {",
    "    server_name $DOMAIN www.$DOMAIN;",
    "    proxy_pass http://127.0.0.1:3000;",
    "}",
    "NG",
    "cat <<-'EOF2'",
    "\tclient_max_body_size 4m;",
    "\tEOF2",
  ].join("\n");
  assert.equal(lintShell(src, "s.sh").some((x) => x.code === "undefined-function"), false);
});

test("извикване СЛЕД затворен heredoc пак се лови", () => {
  const src = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    "cat > x.conf <<NG",
    "    server_name a.example;",
    "NG",
    "deploy_missing",
  ].join("\n");
  const f = lintShell(src, "s.sh").find((x) => x.code === "undefined-function");
  assert.ok(f, "трябва да хване deploy_missing");
  assert.match(f.detail || f.message || JSON.stringify(f), /6: deploy_missing/);
});
