#!/usr/bin/env node
// tools/vps/deploy-check.mjs — статичен проверител за деплой shell скриптове (VPS-аджията).
//
// Хваща типичните рискове в bash деплой БЕЗ да го пуска: липса на `set -euo pipefail` (тихи провали),
// ексфилтрация/ехо на тайни, `curl … | bash` от недоверен източник, опасно `rm -rf` с непроверена
// променлива, `npm ci` без `--omit=dev` в продукция, липса на health-check/rollback след рестарт.
//
// Употреба:  node tools/vps/deploy-check.mjs <файл-или-папка>
// Изход: 0 = чисто/само INFO, 1 = има HIGH находки. Евристичен помощник, не заместител на ревю.

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { isMain } from "../lib/is-main.mjs";

// Оценява едно shell съдържание. Чиста функция — тестваема.
// Заменя съдържанието на heredoc блоковете с празни редове (номерацията се пази).
// Поддържа `<<WORD`, `<<-WORD` и кавичките `<<'WORD'`/`<<"WORD"`.
export function blankHeredocBodies(src) {
  const lines = src.split("\n");
  let end = null;
  let strip = false;
  for (let i = 0; i < lines.length; i++) {
    if (end !== null) {
      const t = strip ? lines[i].replace(/^\t+/, "") : lines[i];
      lines[i] = "";
      if (t === end) end = null;
      continue;
    }
    const h = /<<(-?)\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2/.exec(lines[i]);
    if (h && !/^\s*#/.test(lines[i])) {
      end = h[3];
      strip = h[1] === "-";
    }
  }
  return lines.join("\n");
}

export function lintShell(src, rel) {
  const out = [];
  const add = (sev, code, msg) => out.push({ sev, code, msg, where: rel });
  const lines = src.split("\n");

  // 1) set -euo pipefail (без него грешките текат тихо → полу-деплой)
  //
  // ИЗКЛЮЧЕНИЕ с ИЗРИЧЕН отказ: диагностичен скрипт (smoke тест, здравна
  // проверка) нарочно НЕ ползва `-e` — иначе спира на първата провалена
  // проверка и не докладва останалите, тоест губи точно смисъла си. Такъв
  // скрипт трябва да го КАЖЕ на място с маркер и причина, и пак да пази
  // `-u` и `-o pipefail`. Мълчаливо липсващо `-e` си остава нарушение.
  const optsOut = /#\s*deploy-check:\s*allow-no-errexit\s*—\s*\S/.test(src);
  const hasErrexit = /set\s+-[a-z]*e/.test(src);
  if (!hasErrexit && optsOut) {
    if (!/set\s+-[a-z]*u/.test(src) || !/pipefail/.test(src))
      add("HIGH", "weak-strict-mode", "Отказът от `-e` е допустим за диагностичен скрипт, но `-u` и `-o pipefail` остават задължителни.");
  } else if (!hasErrexit) {
    add("HIGH", "no-strict-mode", "Липсва `set -euo pipefail` — грешка в стъпка не спира скрипта → риск от полу-деплой. Добави го в началото (или `# deploy-check: allow-no-errexit — <причина>`, ако е диагностичен).");
  }

  // 2) Ехо/ексфилтрация на тайна
  //
  // Проверката гони ЛОГ, не запис. `printf 'X=%s\n' "$pass" >> "$env_file"` е
  // как една тайна ЛЕГИТИМНО се ражда на сървъра (autodeploy генерира
  // REDIS_PASSWORD в .env, mode 600) — тя никога не минава през stdout и не
  // стига до CI/journalctl. Първата версия не различаваше двете и обяви точно
  // този запис за изтичане. Затова редът се брои за нарушение САМО ако НЯМА
  // пренасочване към файл — или ако пренасочва към самия stdout/stderr.
  //
  // СТОЙНОСТ, не ДУМА (одит 24.09.2026): първата версия хващаше самата дума —
  // „Fill in ENCRYPTION_KEY, SESSION_SECRET…“, „check BOT_TOKEN“, „rejects invalid
  // bearer token“ бяха „изтичания“, а 4 от 5 находки в SupremeDiscordBot/ бяха
  // такъв шум. Шумът заглушава истинското: сред тях стоеше реален ред, който
  // печаташе `STRIPE_WEBHOOK_SECRET=${WH_SECRET}`. Сега ред се брои, само ако
  // печата СТОЙНОСТ: (а) разгъва тайно наречена променлива ($DB_PASSWORD,
  // ${WH_SECRET}, $secret_value); (б) `ИМЕ=` на тайна, последвано от %s/$…
  // (`printf "API_KEY=%s" "$k"`); (в) `cat` на файл с тайно име. Шестте
  // закотвени изтичания в deploy-check.test.mjs остават хванати.
  // Без гола дума PASS: тя хваща брояча `$pass` в smoke тестовете (pass/fail).
  const SECRET_WORD = "(?:SECRET|PASSWORD|PASSWD|TOKEN|API_KEY|PRIVATE_KEY|_KEY)";
  const PRINTS = /\b(echo|printf|cat)\b/;
  const EXPANDS_SECRET = new RegExp(`\\$\\{?[A-Za-z_]*${SECRET_WORD}[A-Za-z_]*`, "i");
  const NAME_EQ_VALUE = new RegExp(`${SECRET_WORD}[A-Za-z_]*=\\s*(?:%s|\\$)`, "i");
  const CATS_SECRET_FILE = new RegExp(`\\bcat\\s+[^\\n|;&]*${SECRET_WORD}`, "i");
  // Гледаме САМО аргументите СЛЕД командата за печат: `WH_SECRET=$(echo "$json" | …)`
  // е присвояване (изходът се улавя), не печат — „ИМЕ=“ е ПРЕДИ echo.
  const LOGS_A_SECRET = {
    test: (l) => {
      const m = PRINTS.exec(l);
      if (!m) return false;
      const args = l.slice(m.index);
      return EXPANDS_SECRET.test(args) || NAME_EQ_VALUE.test(args) || CATS_SECRET_FILE.test(args);
    },
  };
  const REDIRECT_TO_FILE = />>?\s*("?\$?\{?[A-Za-z_./][^\n|&]*)/;
  const REDIRECT_TO_STD = />>?\s*("?\/dev\/(stdout|stderr|fd\/[12])"?|&[12])/;
  // Група `{ … } > file` / `( … ) > file`: пренасочването стои на ЗАТВАРЯЩИЯ ред,
  // а echo-тата вътре пишат във файла, не в лога (vizitka/deploy/server-setup.sh
  // ражда vizitka.env точно така). Отварящият ред трябва да е гола скоба — функции
  // (`f() {`) и subshell с команда (`( cd … `) не се броят.
  const inFileGroup = new Set();
  const open = [];
  lines.forEach((l, i) => {
    if (/^\s*[{(]\s*(#.*)?$/.test(l)) open.push(i);
    else if (open.length && /^\s*[})]/.test(l)) {
      const start = open.pop();
      const tail = l.replace(/^\s*[})]\s*/, "");
      if (REDIRECT_TO_FILE.test(tail) && !REDIRECT_TO_STD.test(tail))
        for (let j = start + 1; j < i; j++) inFileGroup.add(j);
    }
  });
  const secretToLog = lines.some((l, i) => {
    if (!LOGS_A_SECRET.test(l)) return false;
    if (REDIRECT_TO_STD.test(l)) return true;        // /dev/stdout е ЛОГ (и вътре в група)
    if (inFileGroup.has(i)) return false;            // тялото на `{ … } > file` е ЗАПИС
    return !REDIRECT_TO_FILE.test(l);                // без пренасочване → ЛОГ
  });
  if (secretToLog)
    add("HIGH", "secret-echo", "Тайна се извежда в лог (`echo`/`cat` на SECRET/PASSWORD/TOKEN) — попада в CI/journalctl. Никога не печатай тайни.");
  if (/curl[^\n]*(-d|--data)[^\n]*\$\{?[A-Z_]*(SECRET|TOKEN|KEY|PASSWORD)/i.test(src))
    add("HIGH", "secret-exfil", "Тайна се праща навън през curl (`-d $TOKEN`) — ексфилтрация. Тайните остават на машината (mode 600), не пътуват.");

  // 3) curl|bash от мрежа (пайп към шел изпълнява непроверен код)
  if (/(curl|wget)\s[^\n|]*\|\s*(sudo\s+)?(bash|sh)\b/.test(src))
    add("HIGH", "pipe-to-shell", "`curl … | bash` изпълнява непроверен отдалечен код като root — supply-chain риск. Свали, провери checksum, после пусни.");

  // 4) rm -rf с непроверена променлива (празна → трие root)
  if (/rm\s+-rf?\s+["']?\$\{?[A-Za-z_]/.test(src) && !/:\?|:-|\[\[\s*-[nz]\s*/.test(src))
    add("HIGH", "unsafe-rm", "`rm -rf $VAR` без проверка че `$VAR` е зададена/непразна — при празна стойност трие грешна папка. Ползвай `${VAR:?}` или guard `[[ -n $VAR ]]`.");

  // 5) npm ci без --omit=dev в продукция
  if (/npm\s+(ci|install)\b/.test(src) && !/--omit=dev|--production|NODE_ENV=production/.test(src))
    add("MEDIUM", "dev-deps-in-prod", "`npm ci` без `--omit=dev` в деплой — качва dev зависимости на продукция (по-голяма атакувана повърхност). Добави `--omit=dev`.");

  // 6) Рестарт на услуга без health-check/rollback
  if (/(systemctl\s+restart|docker\s+compose\s+up|docker-compose\s+up)/.test(src) && !/(health|curl\s+-[a-zA-Z]*f|rollback|--wait|healthcheck)/i.test(src))
    add("MEDIUM", "no-healthcheck", "Рестарт/деплой без health-check + rollback — счупен билд остава жив. Провери здравето след рестарт и върни при провал.");

  // 7) sudo без нужда вътре в цикъл/навсякъде (least privilege) — само INFO
  if ((src.match(/\bsudo\b/g) || []).length > 8)
    add("INFO", "sudo-heavy", "Много `sudo` извиквания — обмисли еднократна ескалация или изрична обосновка (least privilege).");

  // 8) Незащитен subshell под `set -e` — един проект убива целия пробег
  //
  // ЗАЩО (VPS-аджията, одит 07.08.2026): `( cd "$d"; bash deploy.sh )` без `||`
  // изглежда безобидно, но при `set -e` ненулевият изход на subshell-а прекратява
  // ЦЕЛИЯ скрипт насред пробега. В монорепо autodeploy това значи, че провалът на
  // един продукт оставя всички следващи неразгърнати, а symlink-ът и резюмето се
  // прескачат — при вече мигрирана база и вдигнати контейнери. Намерено в три
  // блока наведнъж (zabobovdol, supreme, eternaltouch).
  //
  // Ловим само subshell, който ИЗПЪЛНЯВА нещо съществено (`bash …`/`npm …`), не
  // всяко `( cd … && ls )`; и само когато скриптът наистина е под `set -e`.
  //
  // ПОКРИТИЕ НА ЦЕЛИЯ ФАЙЛ (одит 25.09.2026): първата версия ловеше многоредовата
  // форма с мързелив регекс `\( cd … [\s\S]*? ^\)` — той започваше от ЕДНОРЕДОВ
  // subshell (`( cd "$x" && … ) \`) и се „разтягаше“ до първия ред, започващ с `)`,
  // стотици редове по-надолу. С флаг `g` търсенето продължаваше СЛЕД това, тоест
  // всичко между тях беше невидимо: в autodeploy.sh три слепи участъка (≈225–390,
  // 415–921, 991–1284), а в един от тях стоеше истинско нарушение — неохраненият
  // билд на mastilko. Сега краят на всеки subshell се намира с брояч на скоби,
  // който знае за кавички, `$( … )` и коментари, и ВСЕКИ `( cd` се оценява поотделно.
  if (/set\s+-[a-z]*e/.test(src)) {
    const unguarded = [];
    const RX = /^[ \t]*\(\s*cd\s/gm;
    let m;
    while ((m = RX.exec(src)) !== null) {
      const open = src.indexOf("(", m.index);
      const close = subshellEnd(src, open);
      if (close === -1) continue;                                       // незатворен — не гадаем
      const body = src.slice(open, close + 1);
      if (!/\b(bash|sh|npm|pnpm|yarn|docker)\b/.test(body)) continue;  // тривиален subshell
      const eol = src.indexOf("\n", close);
      let after = src.slice(close + 1, eol === -1 ? undefined : eol);
      // Гардът често е пренесен на следващ ред: `) \` + `  || { … }`.
      // Първата версия на това правило не следваше пренасянето и обяви пет
      // напълно защитени блока за нарушители — синтаксис, не съдържание.
      let pos = eol;
      while (/\\\s*$/.test(after) && pos !== -1) {
        const nextEol = src.indexOf("\n", pos + 1);
        after = src.slice(pos + 1, nextEol === -1 ? undefined : nextEol);
        pos = nextEol;
      }
      if (/\|\||&&\s*\{|;\s*then/.test(after)) continue;               // има гард
      const n = src.slice(0, m.index).split("\n").length;
      unguarded.push(`${n}: ${src.slice(m.index, src.indexOf("\n", m.index)).trim().slice(0, 60)}`);
    }
    if (unguarded.length)
      add("HIGH", "unguarded-subshell",
        `Subshell с деплой команда без \`|| { … }\` при \`set -e\` (${unguarded.length} бр.) — провалът на един продукт прекратява целия autodeploy и оставя следващите неразгърнати. Добави \`|| { warn …; deploy_failed=1; return; }\`. Места: ${unguarded.join(" · ")}`);
  }

  // ── Чистене с `ls <шаблон>` при `set -euo pipefail` ─────────────────────────
  //
  // Това е най-тихият възможен провал в целия скрипт и вече ни се случи: при
  // ПРАЗЕН шаблон `ls` връща 2, `pipefail` вдига кода на целия конвейер, а
  // `set -e` прекратява скрипта — БЕЗ нито един ред изход. Деплоят изглежда
  // напълно успешен („✔ … е жив" е последното, което виждаш), но всичко след
  // него не се е случило: `current` symlink-ът не се мести и старите релийзи не
  // се чистят. Измерено на живо — `current` беше от преди седмица, а дискът на
  // 83%, при десетина „успешни" деплоя междувременно.
  //
  // Коварното е, че шаблонът е празен точно когато чистенето е излишно, тоест
  // отказва при нормалния случай, а работи при изключението. При vpsdash редът
  // ПРЕДИ него трие единствения `.bak`, значи провалът беше 100% възпроизводим.
  if (/set\s+-[a-z]*e[a-z]*o?\s+pipefail|set\s+-o\s+pipefail/.test(src)) {
    const bad = [];
    // Само редове, ЗАПОЧВАЩИ с `ls` — заместването на процес (`done < <(ls …)`)
    // не разпространява кода. ПРИСВОЯВАНЕТО го разпространява и е още по-тихо —
    // то има свое правило по-долу (`assign-kills-script`).
    const RX = /^[ \t]*ls\s+-1[^\n]*\|[^\n]*$/gm;
    let m;
    while ((m = RX.exec(src)) !== null) {
      const line = m[0].trim();
      if (/\|\|\s*(true|:)\s*$/.test(line)) continue;
      const n = src.slice(0, m.index).split("\n").length;
      bad.push(`${n}: ${line.slice(0, 80)}`);
    }
    if (bad.length)
      add("HIGH", "cleanup-kills-script",
        `Чистене с \`ls\` без \`|| true\` при \`set -euo pipefail\` (${bad.length} бр.) — празен шаблон връща 2, ` +
        `pipefail го вдига, set -e убива скрипта БЕЗ изход и всичко след него (current symlink, чистене на релийзи) ` +
        `не се изпълнява. Добави \`|| true\`. Места: ${bad.join(" · ")}`);
  }

  // ── Присвояване от конвейер, който МОЖЕ да се провали ───────────────────────
  //
  // Същият клас като горното, но още по-тих и по-рано: `X="$(cmd 2>/dev/null |
  // head -1)"` при `set -euo pipefail`. Липсва ли файлът, `sed`/`grep`/`ls`
  // връща 2, `pipefail` вдига кода на конвейера, присвояването наследява кода,
  // `set -e` прекратява скрипта — а stderr е заглушен, значи НУЛА изход.
  //
  // Реален инцидент: `VIZITKA_PORT="${VIZITKA_PORT:-$(sed -n 's/^PORT=//p'
  // /etc/vizitka/vizitka.env 2>/dev/null | head -1)}"` в блока КОНФИГУРАЦИЯ. На
  // сървър без vizitka целият autodeploy умираше още преди първия проект —
  // включително при `PROJECTS="adblock"`, който няма нищо общо с vizitka.
  // Диагнозата е трудна точно защото няма съобщение: `bash -x` показва реда, а
  // после нищо.
  //
  // `2>/dev/null` в такова присвояване е ДЕКЛАРАЦИЯ на автора, че стойността е
  // по избор → тогава провалът е ОЧАКВАН и трябва да е обезвреден с `|| true`.
  if (/set\s+-[a-z]*e[a-z]*o?\s+pipefail|set\s+-o\s+pipefail/.test(src)) {
    const bad = [];
    // присвояване (вкл. `local x=`, `${X:-$(…)}`), чиято стойност е command
    // substitution с конвейер ИЛИ със заглушен stderr.
    // Присвояването може да НЕ е в началото на реда: `local p; p="$(…)"` е
    // честият шаблон в този скрипт и точно той се изплъзна на първата версия
    // на правилото.
    const RX = /^[^\n]*(?:^|;)[ \t]*(?:local\s+|export\s+|declare\s+)?[A-Za-z_][A-Za-z0-9_]*=(?:"?\$\(|"\$\{[A-Za-z_][A-Za-z0-9_]*:-\$\()[^\n]*$/gm;
    let m;
    while ((m = RX.exec(src)) !== null) {
      const line = m[0].trim();
      // `2>/dev/null` е ДЕКЛАРАЦИЯТА „очаквам провал" — без нея генераторите
      // (`openssl rand | tr`) биха вдигали шум, а те не се провалят на практика.
      if (!/2>\/dev\/null/.test(line)) continue;
      // ВСЯКО `||` обезврежда конвейера, не само `|| true`: `|| echo 100` е
      // легитимният начин да дадеш стойност по подразбиране на място.
      if (/\|\|/.test(line)) continue;
      const n = src.slice(0, m.index).split("\n").length;
      bad.push(`${n}: ${line.slice(0, 80)}`);
    }
    if (bad.length)
      add("HIGH", "assign-kills-script",
        `Присвояване от конвейер, който може да се провали, без \`|| true\` при \`set -euo pipefail\` (${bad.length} бр.) — ` +
        `липсващ файл връща 2, pipefail го вдига, присвояването наследява кода и set -e убива скрипта БЕЗ изход ` +
        `(stderr е заглушен). Добави \`|| true\` вътре в \`$( … )\`. Места: ${bad.join(" · ")}`);
  }

  // ── Извикана, но недефинирана функция ────────────────────────────────────
  //
  // ЗАЩО (червен екип, 08.09.2026): при сливане с main autodeploy.sh беше
  // пресглобен от три парчета и `fivem_indexnow()` — четвъртото — остана
  // навън. `deploy_fivem` я вика на пътя на УСПЕХА; под `set -e` недефинирана
  // функция е exit 127 и деплоят умираше СЛЕД зелената здравна проба: `current`
  // не се мести, старите релийзи не се чистят. `bash -n` минава — той проверява
  // синтаксис, не дали името сочи към нещо. Сензорът: всяко голо извикване на
  // име с долна черта (нашата конвенция за помощни функции — `deploy_x`,
  // `x_indexnow`, `x_ping_y`) трябва да има `име() {` в същия файл. Вградените
  // команди са без долна черта; външните с долна черта са в изрично изброени
  // (EXTERNAL_CMDS — инструментите на PostgreSQL). `x+=(…)` е добавяне към масив.
  //
  // Тялото на heredoc (`<<NG … NG`) е ДАННИ — конфигурация на nginx, systemd и пр., —
  // не shell код: `server_name example.com;` там не е извикване на функция. Без това
  // правилото пищеше за всеки vhost, сглобен с heredoc (vizitka/server-setup.sh,
  // 13.11.2026). Редовете се заменят с празни, за да остане номерацията вярна.
  {
    const EXTERNAL_CMDS = new Set(["pg_restore", "pg_dump", "pg_dumpall", "pg_isready", "pg_ctl", "pg_ctlcluster",
      "pg_lsclusters", "pg_basebackup", "pg_upgrade", "pg_upgradecluster", "pg_createcluster", "pg_dropcluster"]);
    const code = blankHeredocBodies(src);
    const defined = new Set([...code.matchAll(/^[ \t]*([A-Za-z_][A-Za-z0-9_]*)\s*\(\)\s*\{/gm)].map((m) => m[1]));
    const missing = new Map();
    const CALL = /^[ \t]*([a-z][a-z0-9]*_[a-z0-9_]+)\b(?![=(+])/gm;
    let m;
    while ((m = CALL.exec(code)) !== null) {
      const name = m[1];
      if (defined.has(name) || EXTERNAL_CMDS.has(name)) continue;
      const n = code.slice(0, m.index).split("\n").length;
      if (!missing.has(name)) missing.set(name, n);
    }
    if (missing.size)
      add("HIGH", "undefined-function",
        `Извикана функция без дефиниция в същия файл (${missing.size} бр.) — под \`set -e\` това е exit 127 и скриптът умира там, където я вика; \`bash -n\` НЕ го лови. ` +
        `Места: ${[...missing].map(([k, v]) => `${v}: ${k}`).join(" · ")}`);
  }

  return out;
}

// Индексът на `)`, която затваря subshell-а, отворен с `(` на позиция `open`; -1 ако
// няма. Минимален shell лексер: единични кавички (буквални), двойни (с `$( … )` вътре),
// `\` екраниране, `#` коментар в началото на дума. `case` шаблони (`x)`) вътре в
// subshell не се различават — приемлива евристика за деплой скриптове.
export function subshellEnd(src, open) {
  const stack = ["N"];
  for (let i = open + 1; i < src.length; i++) {
    const c = src[i];
    const top = stack[stack.length - 1];
    if (top === "S") { if (c === "'") stack.pop(); continue; }
    if (c === "\\") { i++; continue; }
    if (top === "D") {
      if (c === '"') stack.pop();
      else if (c === "$" && src[i + 1] === "(") { stack.push("N"); i++; }
      continue;
    }
    // top === "N"
    if (c === "#" && (i === 0 || /[\s;(]/.test(src[i - 1]))) {
      const nl = src.indexOf("\n", i);
      if (nl === -1) return -1;
      i = nl - 1;
      continue;
    }
    if (c === "'") stack.push("S");
    else if (c === '"') stack.push("D");
    else if (c === "(") stack.push("N");
    else if (c === ")") { stack.pop(); if (!stack.length) return i; }
  }
  return -1;
}

function walk(dir, acc = []) {
  let entries = [];
  try { entries = readdirSync(dir); } catch { return acc; }
  for (const e of entries) {
    if (["node_modules", ".git", "dist", "build"].includes(e)) continue;
    const p = join(dir, e);
    let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) walk(p, acc); else acc.push(p);
  }
  return acc;
}

function report(findings, root) {
  const order = { HIGH: 0, MEDIUM: 1, INFO: 2 };
  findings.sort((a, b) => order[a.sev] - order[b.sev]);
  if (!findings.length) { console.log("✓ deploy-check: чисто (няма находки)."); return; }
  console.log(`deploy-check — ${findings.length} находки за ${root}:\n`);
  for (const f of findings) console.log(`  [${f.sev}] ${f.code} · ${f.where}\n        ${f.msg}`);
  const h = findings.filter((f) => f.sev === "HIGH").length;
  console.log(`\n${h} HIGH · ${findings.filter((f) => f.sev === "MEDIUM").length} MEDIUM · ${findings.filter((f) => f.sev === "INFO").length} INFO`);
}

function runCli() {
  const root = process.argv[2] || ".";
  if (!existsSync(root)) { report([{ sev: "HIGH", code: "no-path", msg: `Пътят не съществува: ${root}`, where: root }], root); process.exit(1); }
  const files = (statSync(root).isDirectory() ? walk(root) : [root]).filter((f) => [".sh", ".bash"].includes(extname(f)) || /(^|\/)[^.\/]*\.(sh|bash)$/.test(f) || /deploy|autodeploy|install/i.test(f) && extname(f) === "");
  const findings = [];
  for (const f of files) {
    let src = ""; try { src = readFileSync(f, "utf8"); } catch { continue; }
    if (!/^#!.*\b(bash|sh)\b/.test(src) && extname(f) === "") continue; // само реални шел скриптове без разширение
    findings.push(...lintShell(src, f.replace(root, "").replace(/^\//, "") || f));
  }
  report(findings, root);
  process.exit(findings.some((f) => f.sev === "HIGH") ? 1 : 0);
}

if (isMain(import.meta.url)) runCli();
